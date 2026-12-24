import { PLACEMENT } from '#dom-css/behaviours/states/layers'
import { claimName, identifierName } from '#dom-css/names'
import { tokenStylesheet } from '#dom-css/tokens/stylesheet'
import type { DesignDocument, DesignElement } from '#dom-css/types'
import { compact, countBy } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { ExportHTMLFile } from '../bundle'
import { reactComponent } from '../components/react'
import type { ComponentGenerator, ComponentModel } from '../components/types'
import type { GeneratedComponents } from '../components/uses'
import { vueComponent } from '../components/vue'
import { serializeHTML } from '../html'
import { escapeText } from '../markup-text'
import { FontFaceRequests, fontFaceStylesheet, type WebFontFaceResolver } from '../page/fonts'
import { sceneNodeToDesignDocument, type VectorElementRenderer } from '../projection'
import { tidyDesignDocument } from '../tidy'
import { printComponentStories } from './component-stories'
import { storyEntries, type StoryEntry, type StoryScope } from './entries'
import type { StoryGroup, StoryVariant } from './groups'
import { generatedComponents } from './models'
import { fileTags, storyId, VARIANT_TAG } from './names'
import type { StorybookFramework } from './source'
import { printVariantStories, type StoryDesign } from './variant-stories'

export { STORYBOOK_FRAMEWORKS, type StorybookFramework } from './source'
export { STORY_MODES, type StoryMode, type StoryPlan, type StoryTarget } from './entries'

/** The frameworks that a component is generated for. For the others, stories show its HTML. */
const GENERATORS: Partial<Record<StorybookFramework, ComponentGenerator>> = {
  react: reactComponent,
  vue: vueComponent
}

export interface ExportStorybookOptions extends StoryScope {
  /** What the stories are written for; React by default. */
  framework?: StorybookFramework
  /** Repository-relative `.fig`/`.pen` path; adds an `kalka://` design link to stories. */
  linkPath?: string
  /** Takes the picture of a variant that its story shows as the design to compare with. */
  renderDesignImage?: (nodeId: string) => Promise<Uint8Array>
  /** Gives the `<svg>` of a layer that CSS cannot shape. */
  vectorElement?: VectorElementRenderer
  /**
   * Finds the font files the stories' text uses, which ship with them in `fonts/` and load
   * before a story shows, so its text draws in the document's fonts. Without it, text uses
   * whatever fonts Storybook's page has.
   */
  fonts?: WebFontFaceResolver
  /**
   * The folder a document's shared files go in, its fonts and design tokens, which must differ
   * for each document exported into the same place; `kalka/<document>` by default.
   */
  folder?: string
}

export interface StorybookFile extends ExportHTMLFile {
  /** The page of the document that it comes from, by name. */
  page: string
}

/** Makes an element, and those inside, as big as the design says, padding and border included. */
function sizeAsDesigned({ inlineStyle, children }: DesignElement): void {
  const sized = inlineStyle && ('width' in inlineStyle || 'height' in inlineStyle)
  if (sized && !('box-sizing' in inlineStyle)) inlineStyle['box-sizing'] = 'border-box'
  for (const child of children) if (child.type === 'element') sizeAsDesigned(child)
}

/**
 * Takes a variant out of the place it has in its set. It hugs its content if it has no width of
 * its own, as it would otherwise fill the story, which also has no reset for its sizes.
 */
function asStory(document: DesignDocument): DesignDocument {
  for (const root of document.children) {
    if (root.type === 'text') continue
    const placed = root.inlineStyle && 'position' in root.inlineStyle
    root.inlineStyle = omit({ ...root.inlineStyle }, PLACEMENT)
    // The layers placed inside it still go by its corner.
    if (placed) root.inlineStyle.position = 'relative'
    sizeAsDesigned(root)
    if (!('width' in root.inlineStyle)) root.inlineStyle.width = 'fit-content'
  }
  return document
}

/** The variants that get a story, with what each is exported as, the one at rest first. */
function namedVariants(
  { variants, props }: StoryGroup,
  mode: StoryEntry['mode']
): (StoryVariant & { name: string; label: string })[] {
  // The types that the file declares.
  const taken = new Set(['story', 'args'])
  const own = mode === 'variants' ? variants : variants.slice(0, 1)
  return own.map((variant, at) => {
    const atRest = at === 0 || props.length === 0
    const words = atRest ? 'Default' : variant.values.join(' ')
    const values = props.map((prop, index) => `${prop.name}=${variant.values[index]}`)
    return {
      ...variant,
      name: claimName(identifierName(words, 'Variant'), taken, {
        key: (name) => name.toLowerCase()
      }),
      label: atRest ? 'Default' : values.join(', ')
    }
  })
}

/** One export of a document as stories, with what all of its files have in common. */
class StorybookExport {
  readonly files: StorybookFile[] = []
  readonly #graph: SceneGraph
  readonly #options: ExportStorybookOptions
  readonly #framework: StorybookFramework
  /** How many layers go by a name. A link leads to a layer by its name alone. */
  readonly #named: Record<string, number>
  /** Paths of the stylesheets that every story file loads. */
  readonly #styles: string[] = []

  constructor(graph: SceneGraph, options: ExportStorybookOptions) {
    this.#graph = graph
    this.#options = options
    this.#framework = options.framework ?? 'react'
    this.#named = countBy([...graph.getAllNodes()], ({ name }) => name)
  }

  async write(entries: readonly StoryEntry[]): Promise<StorybookFile[]> {
    const [first] = entries
    if (entries.length === 0) return []
    await this.#writeShared(first.page, entries)
    const generate = GENERATORS[this.#framework]
    const components: GeneratedComponents = generate
      ? generatedComponents(this.#graph, entries, this.#options.vectorElement)
      : new Map()
    for (const entry of entries) {
      const component = components.get(entry.group.owner?.id ?? '')
      if (generate && component) await this.#writeComponent(entry, component, generate)
      else await this.#writeVariants(entry)
    }
    return this.files
  }

  #add({ name: page }: SceneNode, path: string, content: string | Uint8Array): void {
    this.files.push({ path, content, page })
  }

  /** The folder that keeps this document's files apart from those of others. */
  #folder(): string {
    const { folder, document = 'document', pageId = '' } = this.#options
    const page = this.#graph.getNode(pageId)?.name
    return folder ?? `kalka/${compact([document, page]).map(storyId).join('-')}`
  }

  /** Writes the fonts and the tokens that the stories use, along with the first page's files. */
  async #writeShared(page: SceneNode, entries: readonly StoryEntry[]): Promise<void> {
    const folder = this.#folder()
    const addStyles = (path: string, css: string) => {
      this.#add(page, path, css)
      this.#styles.push(`./${path}`)
    }
    const fonts = await this.#fonts(entries, `${folder}/fonts`)
    for (const { path, content } of fonts) this.#add(page, path, content)
    // Text waits for its font, so that a story is never seen in another one.
    if (fonts.length > 0)
      addStyles(
        `${folder}/fonts.css`,
        await fontFaceStylesheet(fonts, { from: folder, display: 'block' })
      )
    if (this.#graph.variables.size === 0) return
    // Styles go by the tokens the design is bound to, which have to be there for them.
    const { css } = await tokenStylesheet(this.#graph, { format: 'css' })
    if (css) addStyles(`${folder}/tokens.css`, css)
  }

  async #fonts(entries: readonly StoryEntry[], folder: string) {
    const { fonts } = this.#options
    if (!fonts) return []
    const requests = new FontFaceRequests()
    for (const { node } of entries.flatMap(({ group }) => group.variants))
      requests.addDocument(
        sceneNodeToDesignDocument(this.#graph, node.id, { includeSourceIds: false })
      )
    const faces = requests.all()
    return faces.length > 0 ? fonts(faces, folder) : []
  }

  /** What every story file of an entry says. */
  #about({ title, page }: StoryEntry) {
    return {
      framework: this.#framework,
      title,
      tags: fileTags(page.name),
      styles: this.#styles
    }
  }

  /** A link to the first of some layers that can be found by its name. */
  #link(...names: (string | undefined)[]): string | undefined {
    const { linkPath } = this.#options
    const name = names.find((it) => it !== undefined && this.#named[it] === 1)
    if (!linkPath || !name) return undefined
    return `kalka://open?file=${encodeURIComponent(linkPath)}&node=${encodeURIComponent(name)}`
  }

  async #writeComponent(
    entry: StoryEntry,
    component: ComponentModel,
    generate: ComponentGenerator
  ): Promise<void> {
    const { files, ...generated } = await generate(component)
    for (const { path, content } of files) this.#add(entry.page, path, content)
    const stories = printComponentStories({
      ...this.#about(entry),
      component,
      generated,
      // A gallery is of drawn variants, where a component has its states instead.
      single: entry.mode === 'single',
      designLink: this.#link(entry.group.owner?.name)
    })
    this.#add(entry.page, `${entry.file}.stories.ts`, stories)
  }

  /** A variant's HTML, to stand in a story by itself. */
  #variantHTML({ node }: StoryVariant): string {
    const { vectorElement } = this.#options
    const options = { includeSourceIds: false, vectorElement }
    const document = sceneNodeToDesignDocument(this.#graph, node.id, options)
    return serializeHTML(asStory(tidyDesignDocument(document)))
  }

  async #writeVariants(entry: StoryEntry): Promise<void> {
    const { group, page, file, mode } = entry
    const shown = namedVariants(group, mode)
    const images: string[] = []
    const { renderDesignImage } = this.#options
    if (renderDesignImage) {
      for (const { name, node } of shown) {
        const path = `${file}.design/${name}.png`
        this.#add(page, path, await renderDesignImage(node.id))
        images.push(path)
      }
    }
    const link = (...names: (string | undefined)[]): StoryDesign[] => {
      const found = this.#link(...names)
      return found ? [{ link: found }] : []
    }
    const owner = group.owner?.name
    const stories = printVariantStories({
      ...this.#about(entry),
      group: group.name,
      props: group.props,
      variants: group.variants.map((variant) => ({
        values: variant.values,
        html: this.#variantHTML(variant),
        label: escapeText(variant.values.join(', ') || group.name)
      })),
      images,
      designs: link(owner),
      stories: shown.map(({ name, label, values, node }, at) => ({
        name,
        label,
        values,
        tags: at === 0 ? [] : [VARIANT_TAG],
        designs: [...link(node.name, owner), ...(at < images.length ? [{ image: at }] : [])]
      })),
      gallery: mode === 'gallery'
    })
    this.#add(page, `${file}.stories.ts`, stories)
  }
}

/**
 * Writes a document's components as Storybook stories, one file for each component or set. With
 * `renderDesignImage`, the pictures of its variants go in a `.design` folder of the same name.
 */
export const exportStorybook = (
  graph: SceneGraph,
  options: ExportStorybookOptions = {}
): Promise<StorybookFile[]> =>
  new StorybookExport(graph, options).write(storyEntries(graph, options))
