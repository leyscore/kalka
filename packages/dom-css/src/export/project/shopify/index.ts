import type { ExportHTMLFile } from '#dom-css/export/bundle'
import { countBy } from 'es-toolkit/array'

import { liquid } from '@kalka/emit'
import { INLINE_HTML_TAGS, isHTMLTag } from '@kalka/scene-graph'

import { headingWords, ownName } from '../names'
import { countElements, everyNode, isBlank } from '../nodes'
import type {
  ProjectComponent,
  ProjectLayout,
  ProjectNode,
  ProjectPage,
  ProjectUse,
  SiteProject
} from '../types'
import { themeInfo, themeReadme } from './about'
import { boxOf, PlacedRules, UNBOXED, UNBOXED_CSS, wrapperOf, type SectionBox } from './boxes'
import { rootOf, withStoreFrame } from './frame'
import { BLOCK_ATTRIBUTES, MarkupWriter, type Theme } from './markup'
import { claimFile, CURRENT_PAGE, fileName, labelOf, ThemeAssets, variableName } from './names'
import { SectionSettings, type SettingValues } from './settings'
import { STORE_FILES } from './store'

const { element, output, text, variable } = liquid

/** How many sections Shopify allows in a JSON template. */
const MOST_SECTIONS = 25
/** How long the name of a section may be in the theme editor. */
const LONGEST_NAME = 25

/** How many elements a part inside a page has for it to be a section there. */
const SECTION_ELEMENTS = 8
/** With as many sections as this inside one, they are what a merchant looks for. */
const FEWEST_INSIDE = 2
const SECTION_TAGS = new Set('article aside div footer form header main nav section'.split(' '))

/** What is a section in a layout even when the site has it as plain markup. */
const FRAME_TAGS = new Set(['header', 'footer'])

const HOME = 'index'

interface PlacedBlock {
  type: string
  settings: SettingValues
}

/** A section as a template lists it. */
interface PlacedSection {
  type: string
  settings: SettingValues
  blocks?: Record<string, PlacedBlock>
  block_order?: string[]
}

/** Some of a page, and what is drawn in the box that Shopify puts around it. */
interface SectionSource {
  /** What its file is called after. */
  name: string
  /** The component it is, when it is one, which other pages may have too. */
  component?: string
  box: SectionBox | null
  nodes: ProjectNode[]
  /** The elements that its box holds, or the one that it is. */
  roots: ProjectNode[]
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const setCurrentPage: liquid.LiquidNode[] = [
  {
    type: 'assign',
    name: CURRENT_PAGE,
    expression: { value: variable('template.suffix') }
  },
  text('\n'),
  {
    type: 'when',
    branches: [
      {
        test: { variable: 'template.name', is: [HOME] },
        content: [{ type: 'assign', name: CURRENT_PAGE, expression: { value: { words: HOME } } }]
      }
    ]
  },
  text('\n')
]

/** Whether a node would be in a line of text with what is beside it. */
function isInLine(node: ProjectNode): boolean {
  if (node.type === 'text') return !isBlank(node)
  if (node.type !== 'element') return false
  return isHTMLTag(node.tag) && INLINE_HTML_TAGS.has(node.tag)
}

const isShown = (node: ProjectNode) => node.type !== 'comment' && !isBlank(node)

/** Writes the files of a site as a Shopify theme. */
class ThemeWriter {
  readonly #site: SiteProject
  readonly #theme: Theme
  readonly #files: ExportHTMLFile[] = []
  readonly #sectionFiles = new Set<string>()
  /** Sections already written from a component, which several templates can list. */
  readonly #sections = new Map<string, PlacedSection>()
  readonly #drawn = new Set<string>()
  readonly #blocks = new Set<string>()
  /** The components that the site has in one place only. */
  readonly #single: ReadonlySet<string>
  /** The sections that the layout always has. */
  readonly #fixed: Record<string, PlacedSection> = {}
  #hasUnboxed = false

  constructor(site: SiteProject) {
    this.#site = site
    const trees = [site.layout.tree, ...site.pages.map(({ body }) => body)]
    const nodes = [...trees, ...site.components.map(({ tree }) => tree)].flatMap((tree) => [
      ...everyNode(tree)
    ])
    const uses = countBy(nodes, (node) => (node.type === 'use' ? node.component : ''))
    this.#single = new Set(Object.keys(uses).filter((name) => uses[name] === 1))
    // One of the store's own snippets.
    const taken = new Set(['store-product-card'])
    this.#theme = {
      assets: new ThemeAssets(site),
      components: new Map(site.components.map((component) => [component.name, component])),
      snippets: new Map(
        site.components.map(({ name }) => [name, claimFile(fileName(name, 'part'), taken)])
      )
    }
  }

  #write(path: string, file: liquid.LiquidFile): void {
    const { keepsSpaces } = this.#site
    this.#files.push({ path, content: liquid.printFile({ keepsSpaces, ...file }) })
  }

  /** Has the theme get the snippets that a file draws. */
  #use({ snippets, blocks }: MarkupWriter): void {
    for (const name of snippets) this.#drawn.add(name)
    for (const name of blocks) this.#blocks.add(name)
  }

  /** The component that a node draws and that no prop changes, but for the page it is on. */
  #plainComponent(node: ProjectNode): ProjectComponent | undefined {
    if (node.type !== 'use' || Object.values(node.content).some((nodes) => nodes.length > 0))
      return undefined
    const component = this.#theme.components.get(node.component)
    return component?.props.every(({ name }) => name === 'page') ? component : undefined
  }

  /** What a component that is in one place only draws there. */
  #singleTree = (use: ProjectUse): ProjectNode[] | null =>
    (this.#single.has(use.component) && this.#plainComponent(use)?.tree) || null

  /** Whether a node inside others is a part of the page that people would call a section. */
  #isSectionInside(node: ProjectNode): boolean {
    const root = node.type === 'use' ? this.#singleTree(node)?.at(0) : undefined
    return (
      root?.type === 'element' &&
      SECTION_TAGS.has(root.tag) &&
      countElements([root]) >= SECTION_ELEMENTS
    )
  }

  /** One node of a page or of the layout as a section of its own, which `place` can name. */
  #ownSection(node: ProjectNode, place?: string): SectionSource | null {
    const component = this.#plainComponent(node)
    const [root] = component?.tree ?? [node]
    if (root.type !== 'element') return null
    const box = boxOf(root)
    const own = FRAME_TAGS.has(root.tag) ? root.tag : (ownName(root) ?? headingWords(root))
    const name = component?.name ?? own ?? place ?? root.tag
    if (!box && !component) return null
    return {
      name,
      component: component?.name,
      box,
      nodes: box ? root.children : [root],
      roots: [root]
    }
  }

  #section(source: SectionSource, isFixed = false): PlacedSection {
    const known = source.component && this.#sections.get(source.component)
    if (known) return known
    const { box, nodes } = source
    const type = claimFile(fileName(source.name, 'section'), this.#sectionFiles)
    const settings = new SectionSettings()
    const writer = new MarkupWriter(this.#theme, { settings, inline: this.#singleTree })
    const markup = writer.file(nodes)
    this.#use(writer)
    if (!box) this.#hasUnboxed = true

    const section: PlacedSection = { type, settings: settings.values }
    const { blocks } = settings
    if (blocks) {
      const placed = blocks.values.map((values, at): [string, PlacedBlock] => [
        `${blocks.type}_${at + 1}`,
        { type: blocks.type, settings: values }
      ])
      section.blocks = Object.fromEntries(placed)
      section.block_order = placed.map(([id]) => id)
    }
    const name = labelOf(type).slice(0, LONGEST_NAME)
    const preset = {
      name,
      settings: section.settings,
      ...(section.blocks && { blocks: Object.values(section.blocks) })
    }
    this.#write(`sections/${type}.liquid`, {
      template: [...(writer.usesPage ? setCurrentPage : []), ...markup],
      schema: {
        name,
        ...(box ?? { tag: 'div', class: UNBOXED }),
        settings: settings.list,
        ...(blocks && {
          blocks: [{ type: blocks.type, name: blocks.name, settings: blocks.settings }]
        }),
        // The layout has its sections for good: only those of pages can be added elsewhere.
        ...(!isFixed && { presets: [preset] })
      }
    })
    if (source.component) this.#sections.set(source.component, section)
    return section
  }

  // --- Pages ---

  /**
   * The parts of a page, each to be a section, or null when boxes around them would have the
   * page drawn otherwise.
   */
  #parts(nodes: ProjectNode[], css: string, slug: string): SectionSource[] | null {
    const shown = nodes.filter(isShown)
    if (shown.length === 0) return null
    const rules = new PlacedRules(css)
    const place = slug === HOME ? 'home' : slug
    const loose = (group: ProjectNode[]): SectionSource => ({
      name: `${place} content`,
      box: null,
      nodes: group,
      roots: group.filter(isShown).map((node) => rootOf(node, this.#theme.components))
    })
    const parts: SectionSource[] = []
    if (shown.some(isInLine)) parts.push(loose(nodes))
    else {
      let group: ProjectNode[] = []
      const close = () => {
        if (group.some(isShown)) parts.push(loose(group))
        group = []
      }
      for (const node of nodes) {
        const own = this.#ownSection(node, place)
        if (!own) {
          group.push(node)
          continue
        }
        close()
        parts.push(own)
      }
      close()
    }
    const isChanged =
      parts.some(({ box }) => !box) &&
      parts.some(({ box, roots }) =>
        roots.some((root) => rules.isFor(root, box ? 'order' : undefined))
      )
    return isChanged || parts.length > MOST_SECTIONS ? null : parts
  }

  /** A template that lists sections, for a merchant to change, or one that is all Liquid. */
  page(page: ProjectPage): void {
    const template = page.slug === HOME ? HOME : `page.${page.slug}`
    const css = `${this.#site.css}\n${page.css}`
    const shown = page.body.filter(isShown)
    const only = shown.at(0)
    const wrapper =
      shown.length === 1 && only?.type === 'element' && countElements(only.children) > 0
        ? wrapperOf(only)
        : null
    const inside =
      wrapper && only?.type === 'element' ? this.#parts(only.children, css, page.slug) : null
    // A wrapper is worth leaving out of the sections only for there to be some.
    const isMain = only?.type === 'element' && only.tag === 'main'
    const listed = isMain || inside?.some(({ box }) => box) ? inside : null
    const parts = listed ?? this.#parts(page.body, css, page.slug)
    if (!parts || parts.some((part) => this.#holdsSections(part)))
      return this.#liquidPage(template, page, new PlacedRules(css))

    const sections: Record<string, PlacedSection> = {}
    const ids = new Set<string>()
    for (const part of parts) {
      const section = this.#section(part)
      sections[claimFile(section.type, ids)] = section
    }
    const content = json({
      ...(listed && { wrapper }),
      sections,
      order: Object.keys(sections)
    })
    this.#files.push({ path: `templates/${template}.json`, content })
  }

  /** Whether a part has the sections of its page inside it, further in than a template can list. */
  #holdsSections({ component, nodes }: SectionSource): boolean {
    if (component) return false
    const inside = [...everyNode(nodes)].filter((node) => this.#isSectionInside(node))
    return inside.length >= FEWEST_INSIDE
  }

  /** A page whose sections are where its markup has them, to be changed but not moved. */
  #liquidPage(template: string, { body }: ProjectPage, rules: PlacedRules): void {
    const writer = new MarkupWriter(this.#theme, {
      use: (use) => (this.#isSectionInside(use) ? this.#fixedSection(use, rules) : null)
    })
    const markup = writer.file(body)
    this.#use(writer)
    this.#write(`templates/${template}.liquid`, {
      template: [...(writer.usesPage ? setCurrentPage : []), ...markup]
    })
  }

  // --- Layout ---

  /** A part of a file as a section that is always there, when its box changes nothing. */
  #fixedSection(node: ProjectNode, rules: PlacedRules): liquid.LiquidNode | null {
    const source = this.#ownSection(node) ?? this.#framePart(node)
    if (!source || (!source.box && source.roots.some((root) => rules.isFor(root)))) return null
    const section = this.#section(source, true)
    this.#fixed[section.type] = section
    return { type: 'section', name: section.type }
  }

  /** A header or a footer that no box of Shopify's can be, to go in one. */
  #framePart(node: ProjectNode): SectionSource | null {
    if (node.type !== 'element' || !FRAME_TAGS.has(node.tag)) return null
    return { name: node.tag, box: null, nodes: [node], roots: [node] }
  }

  /** What only some pages have in their head. */
  #pageHead(writer: MarkupWriter): liquid.LiquidNode[] {
    const branches = this.#site.pages.flatMap(
      ({ slug, css, head }): liquid.LiquidBranch<liquid.LiquidNode[]>[] => {
        const own = [
          ...(css ? [stylesheet(`page-${slug}.css`)] : []),
          ...head.map((node) => writer.nodes([node])).map((nodes) => nodes[0])
        ]
        if (own.length === 0) return []
        const content = [...own.flatMap((node) => [text('\n'), node]), text('\n')]
        return [{ test: { variable: CURRENT_PAGE, is: [slug] }, content }]
      }
    )
    return branches.length > 0 ? [{ type: 'branches', branches }] : []
  }

  layout(layout: ProjectLayout): void {
    const { pages, css, fontCSS, script } = this.#site
    const rules = new PlacedRules([css, ...pages.map((page) => page.css)].join('\n'))
    const writer = new MarkupWriter(this.#theme, {
      use: (use) => this.#fixedSection(use, rules)
    })
    const { lang, ...html } = layout.html
    const language: liquid.LiquidAttribute[] =
      typeof lang === 'object'
        ? writer.attributes({ lang })
        : [{ name: 'lang', value: [output(variable('request.locale.iso_code'))] }]
    const allHeads = [layout.head, ...pages.map((page) => page.head)].flat()
    const pageHead = this.#pageHead(writer)
    const head = [
      element('meta', [liquid.attribute('charset', 'utf-8')]),
      element('meta', [
        liquid.attribute('name', 'viewport'),
        liquid.attribute('content', 'width=device-width, initial-scale=1')
      ]),
      element('title', [], [output(variable('page_title'), { name: 'escape' })]),
      ...(allHeads.some(isDescription) ? [] : [DESCRIPTION]),
      CANONICAL,
      output(variable('content_for_header')),
      ...(fontCSS ? [stylesheet('fonts.css')] : []),
      stylesheet('global.css'),
      stylesheet('store.css'),
      ...(script ? [CONTROLS] : []),
      ...layout.head.flatMap((node) => writer.nodes([node])),
      ...pageHead
    ]
    const line = text('\n')
    const content = this.#content(layout.tree, writer, rules)
    const [htmlAttributes, bodyAttributes] = [html, layout.body].map((part) =>
      writer.attributes(part)
    )
    const usesPage = writer.usesPage || pageHead.length > 0
    this.#use(writer)
    this.#write('layout/theme.liquid', {
      template: [
        ...(usesPage ? setCurrentPage : []),
        { type: 'doctype' },
        line,
        element(
          'html',
          [...language, ...htmlAttributes],
          [
            line,
            element('head', [], [...head.flatMap((node) => [line, node]), line]),
            line,
            element('body', bodyAttributes, content),
            line
          ]
        )
      ]
    })
  }

  /** The body, with what a page puts in it where Shopify gives that. */
  #content(tree: ProjectNode[], writer: MarkupWriter, rules: PlacedRules): liquid.LiquidNode[] {
    return tree.flatMap((node): liquid.LiquidNode[] => {
      if (node.type === 'content') return [output(variable('content_for_layout'))]
      const holdsPage = node.type === 'element' && holdsContent(node.children)
      if (!holdsPage) {
        const isPart = node.type === 'element' && FRAME_TAGS.has(node.tag)
        const section = isPart ? this.#fixedSection(node, rules) : null
        return section ? [section] : writer.nodes([node])
      }
      const { tag, attributes, children, keepsSpaces } = node
      const inner = this.#content(children, writer, rules)
      return [{ ...element(tag, writer.attributes(attributes), inner), keepsSpaces }]
    })
  }

  // --- The rest ---

  /** The snippets of what has been drawn, and of what those draw. */
  #snippets(): void {
    // A set gives what is added to it on the way too.
    for (const name of this.#drawn) {
      const component = this.#theme.components.get(name)
      if (!component) continue
      const isBlock = this.#blocks.has(name) && component.tree.at(0)?.type === 'element'
      const { props } = component
      const writer = new MarkupWriter(this.#theme, { props, isBlock })
      const template = writer.file(component.tree)
      this.#use(writer)
      const parameters = props.map(({ name: prop, type, optional }): liquid.LiquidParameter => ({
        name: variableName(prop),
        type: type === 'flag' ? 'boolean' : 'string',
        optional
      }))
      if (isBlock) parameters.push({ name: BLOCK_ATTRIBUTES, type: 'string', optional: true })
      this.#write(`snippets/${this.#theme.snippets.get(name) ?? name}.liquid`, {
        parameters,
        template
      })
    }
  }

  all(): ExportHTMLFile[] {
    const { assets } = this.#theme
    const { pages, layout, css, fontCSS, fonts, script } = this.#site
    this.layout(layout)
    for (const page of pages) this.page(page)
    this.#snippets()
    const sheet = (name: string, rules: string) => ({
      path: `assets/${name}`,
      content: `${assets.stylesheet(rules).trim()}\n`
    })
    return [
      { path: 'README.md', content: themeReadme(this.#site) },
      ...this.#files,
      ...STORE_FILES,
      { path: 'config/settings_schema.json', content: json([themeInfo(this.#site)]) },
      {
        path: 'config/settings_data.json',
        content: json({ current: { sections: this.#fixed } })
      },
      sheet('global.css', this.#hasUnboxed ? `${css}\n${UNBOXED_CSS}` : css),
      ...pages.filter((page) => page.css).map((page) => sheet(`page-${page.slug}.css`, page.css)),
      ...(fontCSS
        ? [{ path: 'assets/fonts.css', content: `${assets.fontStylesheet(fontCSS).trim()}\n` }]
        : []),
      ...(script ? [{ path: `assets/${CONTROLS_SCRIPT}`, content: script }] : []),
      ...fonts.map(({ path, content }) => ({ path: `assets/${assets.font(path)}`, content })),
      ...this.#site.assets.map(({ path, content }) => ({
        path: `assets/${assets.image(path)}`,
        content
      }))
    ]
  }
}

const holdsContent = (nodes: readonly ProjectNode[]): boolean =>
  nodes.some(
    (node) => node.type === 'content' || (node.type === 'element' && holdsContent(node.children))
  )

const stylesheet = (file: string) =>
  output({ words: file }, { name: 'asset_url' }, { name: 'stylesheet_tag' })

const CONTROLS_SCRIPT = 'controls.js'

const CONTROLS = element('script', [
  { name: 'src', value: [output({ words: CONTROLS_SCRIPT }, { name: 'asset_url' })] },
  liquid.attribute('defer', null)
])

const isDescription = (node: ProjectNode) =>
  node.type === 'element' && node.tag === 'meta' && node.attributes.name === 'description'

const DESCRIPTION: liquid.LiquidNode = {
  type: 'branches',
  branches: [
    {
      test: { variable: 'page_description', on: true },
      content: [
        element('meta', [
          liquid.attribute('name', 'description'),
          { name: 'content', value: [output(variable('page_description'), { name: 'escape' })] }
        ])
      ]
    }
  ]
}

const CANONICAL = element('link', [
  liquid.attribute('rel', 'canonical'),
  { name: 'href', value: [output(variable('canonical_url'))] }
])

/**
 * A site as a Shopify theme, to upload as a zip or to push with Shopify's command line. Its
 * sections, and the cards in them, are what a merchant changes in the theme editor.
 */
export const shopifyTheme = (site: SiteProject): ExportHTMLFile[] =>
  new ThemeWriter(withStoreFrame(site)).all()
