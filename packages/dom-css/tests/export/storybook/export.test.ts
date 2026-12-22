import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { drawVariants, switchSet } from '#dom-css-tests/behaviours/library'
import {
  at,
  component,
  draw,
  frame,
  line,
  size,
  solid,
  words,
  type Sketch
} from '#dom-css-tests/drawing'
import { cardFields, designSystem } from '#dom-css-tests/tokens/design-system'
import { exportStorybook, type ExportStorybookOptions } from '#dom-css/index'

import { es } from '@kalka/emit'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

const folder = await mkdtemp(join(tmpdir(), 'kalka-storybook-'))
afterAll(() => rm(folder, { recursive: true, force: true }))

type Args = Record<string, string | boolean>

interface Story {
  name: string
  args: Args
  tags?: string[]
  render?: () => string
  parameters?: { design: { name: string; type: string; url: string }[] }
}

/** A module of stories as Storybook loads it. */
interface Stories {
  meta: {
    title: string
    tags: string[]
    args: Args
    argTypes: Record<string, unknown>
    render: (args: Args) => string
  }
  stories: Record<string, Story>
}

/** What an export wrote, by path. */
class Files {
  constructor(private readonly files: Awaited<ReturnType<typeof exportStorybook>>) {}

  get paths(): string[] {
    return this.files.map(({ path }) => path)
  }

  text(path: string): string {
    const file = this.files.find((each) => each.path === path)
    if (!file) throw new Error(`${path} is not among ${this.paths.join(', ')}`)
    return String(file.content)
  }

  async stories(name: string): Promise<Stories> {
    const path = join(await mkdtemp(join(folder, `${name}-`)), 'stories.ts')
    await writeFile(path, this.text(`${name}.stories.ts`))
    const { default: meta, ...stories } = await import(path)
    return { meta, stories }
  }

  /** The files that a module imports. */
  imports(path: string): string[] {
    return es
      .children(es.parseModule(this.text(path)), 'body')
      .filter(({ type }) => type === 'ImportDeclaration')
      .map((node) => String(es.child(node, 'source')?.value))
  }
}

async function exportHTML(
  graph: SceneGraph,
  options: Omit<ExportStorybookOptions, 'framework'> = {}
): Promise<Files> {
  return new Files(await exportStorybook(graph, { framework: 'html', ...options }))
}

/** A document whose pages have these layers, by the name of the page. */
function library(pages: Record<string, Sketch[]>): SceneGraph {
  const graph = new SceneGraph()
  for (const [name, sketches] of Object.entries(pages)) addPage(graph, name, ...sketches)
  return graph
}

function pageNamed(graph: SceneGraph, name: string): SceneNode {
  const page = graph.getPages().find((each) => each.name === name)
  if (!page) throw new Error(`There is no page ${name}`)
  return page
}

function addPage(graph: SceneGraph, name: string, ...sketches: Sketch[]): SceneNode {
  const page = graph.addPage(name)
  for (const sketch of sketches) draw(graph, page.id, sketch)
  return page
}

/** A button in two sizes, each of which says its own in what would be bold in HTML. */
function buttons(): SceneGraph {
  const { graph, set } = drawVariants('Button', {
    axes: { Size: ['Small', 'Large'] },
    look: ({ Size }) => [size(Size === 'Large' ? 160 : 80, 40), words('Label', `<b>${Size}</b>`)]
  })
  graph.insertChildAt(set.id, graph.addPage('Library').id, 0)
  return graph
}

describe('the stories of a component set', () => {
  test('show its variants, chosen by their properties', async () => {
    const files = await exportHTML(buttons())
    expect(files.paths).toEqual(['Button.stories.ts'])
    const { meta, stories } = await files.stories('Button')
    expect(meta).toMatchObject({
      title: 'Library/Button',
      args: { Size: 'Small' },
      argTypes: { Size: { control: 'select', options: ['Small', 'Large'] } }
    })
    expect(stories.Default).toMatchObject({ name: 'Default', args: { Size: 'Small' } })
    expect(stories.Large).toMatchObject({ name: 'Size=Large', args: { Size: 'Large' } })

    const large = meta.render({ Size: 'Large' })
    expect(large).toContain('width: 160px')
    expect(large).toContain('&lt;b&gt;Large&lt;/b&gt;')
    expect(() => meta.render({ Size: 'Huge' })).toThrow('Button has no variant ["Huge"]')
  })

  test('come in the order of the variants, which their module does not keep', async () => {
    const { graph } = drawVariants('Button', {
      axes: { Size: ['Small', 'Medium', 'Large'] },
      look: () => [size(80, 40)]
    })
    const text = (await exportHTML(graph)).text('Button.stories.ts')
    const names = Array.from(text.matchAll(/^export const (\w+)/gm), ([, name]) => name)
    expect(names).toEqual(['Default', 'Medium', 'Large'])
  })

  test('have tags to hide a page by, or all but one story of a component', async () => {
    const { meta, stories } = await (await exportHTML(buttons())).stories('Button')
    expect(meta.tags).toEqual(['kalka', 'page:library'])
    expect(stories.Default.tags).toBeUndefined()
    expect(stories.Large.tags).toEqual(['variant'])
  })

  test('are told apart by layer when their properties do not do it', async () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.addPage('Library').id, { name: 'Chip' })
    for (const width of [40, 60]) draw(graph, set.id, component('Chip', size(width, 20)))
    const { meta } = await (await exportHTML(graph)).stories('Chip')
    expect(meta.args).toEqual({ Variant: 'Chip' })
    expect(meta.render({ Variant: 'Chip 2' })).toContain('width: 60px')
  })

  test('have the props of its behaviour, in place of the properties that draw it', async () => {
    const { graph, set } = switchSet()
    // Each variant has a width of its own, to see which one a story shows.
    const widths = new Map<string, number>()
    for (const [index, variant] of graph.getChildren(set.id).entries()) {
      widths.set(variant.name, 41 + index)
      graph.updateNode(variant.id, { width: 41 + index })
    }
    const { meta, stories } = await (await exportHTML(graph)).stories('Switch')
    const rest = { checked: false, Interaction: 'Default', disabled: false }
    expect(meta.args).toEqual(rest)
    expect(meta.argTypes).toEqual({
      checked: { control: 'boolean' },
      disabled: { control: 'boolean' },
      Interaction: { table: { disable: true } }
    })
    for (const [args, variant] of [
      [{ checked: true }, 'State=On, Interaction=Default'],
      [{ Interaction: 'Hover' }, 'State=Off, Interaction=Hover'],
      [{ checked: true, disabled: true }, 'State=On, Interaction=Disabled']
    ] as const)
      expect(meta.render({ ...rest, ...args })).toContain(`width: ${widths.get(variant)}px`)

    // What is drawn as an interaction is one, except to be disabled, which is a prop.
    expect(stories.OnHover.args).toEqual({ ...rest, checked: true, Interaction: 'Hover' })
    expect(stories.OffDisabled.args).toEqual({ ...rest, disabled: true })
  })
})

describe('the files of a library', () => {
  test('are one for each component, and one for those named as a group', async () => {
    const graph = library({
      Icons: [
        component('Icon/Arrow', size(16, 16)),
        component('Icon/Check', size(24, 24)),
        component('Badge', size(32, 16))
      ]
    })
    const page = pageNamed(graph, 'Icons')
    const files = await exportHTML(graph, { pageId: page.id })
    expect(files.paths).toEqual(['Badge.stories.ts', 'Icon.stories.ts'])
    const icon = await files.stories('Icon')
    expect(icon.meta.title).toBe('Icons/Icon')
    expect(icon.meta.render({ Variant: 'Check' })).toContain('width: 24px')
    expect((await files.stories('Badge')).meta.render({})).toContain('width: 32px')
  })

  test('say which page they come from, and that they are generated', async () => {
    const graph = buttons()
    addPage(graph, 'Icons', component('Star', size(8, 8)))
    const files = await exportStorybook(graph, { framework: 'html' })
    expect(files.map(({ path, page }) => `${page}: ${path}`)).toEqual([
      'Library: Button.stories.ts',
      'Icons: Star.stories.ts'
    ])
    expect(String(files[0].content)).toStartWith(
      '// Generated by Kalka. Re-export to update; edits are overwritten.\n'
    )
  })

  test('are titled after the document, and after the page when there are several', async () => {
    const graph = buttons()
    const titleOf = async (name: string) =>
      (await (await exportHTML(graph, { document: 'Kit' })).stories(name)).meta.title
    expect(await titleOf('Button')).toBe('Kit/Button')
    addPage(graph, 'Forms', component('Input', size(10, 10)))
    expect(await titleOf('Button')).toBe('Kit/Library/Button')
    expect(await titleOf('Input')).toBe('Kit/Forms/Input')
  })

  test('are numbered when components have the same name, on any page', async () => {
    const card = component('Card', size(10, 10))
    // Storybook makes no difference between capitals in the ids that it takes from titles.
    const graph = library({ Library: [card, card], library: [card], Other: [card] })
    const files = await exportHTML(graph)
    const names = ['Card', 'Card2', 'Card3', 'Card4']
    expect(files.paths).toEqual(names.map((name) => `${name}.stories.ts`))
    const all = await Promise.all(names.map((name) => files.stories(name)))
    expect(all.map(({ meta }) => meta.title)).toEqual([
      'Library/Card',
      'Library/Card 2',
      'library/Card 3',
      'Other/Card'
    ])
    // Exporting one page alone writes over the files of that page, and not of another.
    const other = pageNamed(graph, 'Other')
    expect((await exportHTML(graph, { pageId: other.id })).paths).toEqual(['Card4.stories.ts'])
  })

  test('are what the plan of the caller asks for', async () => {
    const graph = buttons()
    const page = pageNamed(graph, 'Library')
    for (const name of ['Badge', 'Internal']) draw(graph, page.id, component(name, size(10, 10)))
    const files = await exportHTML(graph, {
      renderDesignImage: async () => new Uint8Array([1]),
      plan({ name }) {
        if (name === 'Internal') return { stories: 'none' }
        return { stories: name === 'Badge' ? 'single' : 'gallery', title: 'Kit/Button' }
      }
    })
    // Neither has a story for each variant, so there is one image of each design.
    expect(files.paths).toEqual([
      'Button.design/Default.png',
      'Button.stories.ts',
      'Badge.design/Default.png',
      'Badge.stories.ts'
    ])
    const button = await files.stories('Button')
    const badge = await files.stories('Badge')
    expect(Object.keys(button.stories).sort()).toEqual(['Default', 'Gallery'])
    expect(Object.keys(badge.stories)).toEqual(['Default'])
    // Titles that a caller chose are kept apart like any other.
    expect([button.meta.title, badge.meta.title]).toEqual(['Kit/Button', 'Kit/Button 2'])

    // The gallery has every variant with its name under it.
    const gallery = button.stories.Gallery.render?.() ?? ''
    expect(gallery.match(/<figure/g)).toHaveLength(2)
    expect(gallery).toContain('&lt;b&gt;Small&lt;/b&gt;')
    expect(gallery).toContain(
      '<figcaption style="font: 12px system-ui, sans-serif; color: #6b7280">Large</figcaption>'
    )
  })

  test('wrap the HTML for the framework, where no component is to be generated', async () => {
    const wrapped = async (framework: 'react' | 'vue') => {
      const plan = () => ({ generate: false })
      const files = await exportStorybook(buttons(), { framework, plan })
      return new Files(files).text('Button.stories.ts')
    }
    const react = await wrapped('react')
    expect(react).toContain("from '@storybook/react-vite'")
    expect(react).toContain('dangerouslySetInnerHTML')
    expect(react).not.toContain('kalka://')
    const vue = await wrapped('vue')
    expect(vue).toContain("from '@storybook/vue3-vite'")
    expect(vue).toContain("h('div', { innerHTML: variantHTML(args) })")
  })
})

describe('what stories load', () => {
  test('has the tokens that their styles refer to', async () => {
    const graph = designSystem()
    addPage(graph, 'Library', component('Badge', {}, frame('Card', cardFields())))
    const files = await exportHTML(graph, { document: 'Kit' })
    expect(files.imports('Badge.stories.ts')).toContain('./kalka/kit/tokens.css')
    expect(files.text('Badge.stories.ts')).toContain('var(--color-primary)')
    expect(files.text('kalka/kit/tokens.css')).toContain('--color-primary:')
  })

  type FontSource = NonNullable<ExportStorybookOptions['fonts']>
  const findAll: FontSource = async (fonts, into) =>
    fonts.map((font) => ({
      ...font,
      style: 'normal',
      format: 'woff2',
      path: `${into}/${font.family.toLowerCase()}-${font.weight}.woff2`,
      content: new Uint8Array([1])
    }))

  test('has the fonts of their text, which shows once they are there', async () => {
    const files = await exportHTML(buttons(), { document: 'Kit', fonts: findAll })
    expect(files.imports('Button.stories.ts')).toContain('./kalka/kit/fonts.css')
    expect(files.paths.filter((path) => path.endsWith('.woff2'))).toEqual([
      'kalka/kit/fonts/inter-400.woff2'
    ])
    const css = files.text('kalka/kit/fonts.css')
    expect(css).toContain('url("fonts/inter-400.woff2")')
    expect(css).toContain('font-display: block')
  })

  test('is in the folder that the caller names, when there is any', async () => {
    const named = await exportHTML(buttons(), { folder: 'kalka/kit-design', fonts: findAll })
    expect(named.paths).toContain('kalka/kit-design/fonts.css')
    const none = await exportHTML(buttons(), { fonts: async () => [] })
    expect(none.paths).toEqual(['Button.stories.ts'])
    expect(none.imports('Button.stories.ts').filter((path) => path.endsWith('.css'))).toEqual([])
  })
})

describe('the design of a story', () => {
  const linkTo = (layer: string) => `kalka://open?file=design%2Fui%20kit.fig&node=${layer}`
  const linkPath = 'design/ui kit.fig'

  test('opens in Kalka at the variant, by its name', async () => {
    const text = (await exportHTML(buttons(), { linkPath })).text('Button.stories.ts')
    expect(text).toContain(linkTo('Button'))
    expect(text).toContain(linkTo('Size%3DLarge'))
  })

  test('opens at the set when another layer has that name, and not at all when both are', async () => {
    const graph = buttons()
    addPage(graph, 'Other', frame('Size=Small'))
    const design = async (story: string) => {
      const { stories } = await (await exportHTML(graph, { linkPath })).stories('Button')
      return stories[story].parameters?.design.map(({ url }) => url)
    }
    expect(await design('Default')).toEqual([linkTo('Button')])
    expect(await design('Large')).toEqual([linkTo('Size%3DLarge')])

    addPage(graph, 'More', frame('Button'))
    const text = (await exportHTML(graph, { linkPath })).text('Button.stories.ts')
    expect(text).toContain(linkTo('Size%3DLarge'))
    expect(text).not.toContain(linkTo('Button'))
    expect(text).not.toContain(linkTo('Size%3DSmall'))
  })

  test('is also an image of each variant', async () => {
    const graph = buttons()
    const drawn: (string | undefined)[] = []
    const files = await exportHTML(graph, {
      linkPath,
      async renderDesignImage(nodeId) {
        drawn.push(graph.getNode(nodeId)?.name)
        return new Uint8Array([1])
      }
    })
    expect(drawn).toEqual(['Size=Small', 'Size=Large'])
    expect(files.paths).toEqual([
      'Button.design/Default.png',
      'Button.design/Large.png',
      'Button.stories.ts'
    ])
    const { stories } = await files.stories('Button')
    const [link, image] = stories.Large.parameters?.design ?? []
    expect(link.url).toBe(linkTo('Size%3DLarge'))
    expect(image).toMatchObject({ name: 'Design', type: 'image' })
    expect(image.url).toEndWith('/Button.design/Large.png')
  })
})

describe('a component alone in a story', () => {
  const rootStyle = (html: string) => /^<div style="([^"]*)"/.exec(html)?.[1].split('; ') ?? []

  test('is as wide as its content where it hugs it, and as drawn with its borders', async () => {
    const hugs = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
    const dot = frame('Dot', { ...size(20, 20), strokes: [line(2, solid(0, 0, 0))] })
    const tag = component('Tag', { layoutMode: 'HORIZONTAL', ...hugs, paddingLeft: 8 }, dot)
    const { meta } = await (await exportHTML(library({ Library: [tag] }))).stories('Tag')
    const html = meta.render({})
    // A block would be as wide as the canvas of the story.
    expect(rootStyle(html)).toContain('width: fit-content')
    expect(html).toMatch(
      /<div style="[^"]*width: 20px[^"]*box-sizing: border-box|<div style="[^"]*box-sizing: border-box[^"]*width: 20px/
    )
  })

  test('is not where its set has it', async () => {
    const graph = buttons()
    for (const variant of graph.nodesNamed('Size='))
      graph.updateNode(variant.id, at(120, 20, variant.width, variant.height))
    const { meta } = await (await exportHTML(graph)).stories('Button')
    const style = rootStyle(meta.render({ Size: 'Large' }))
    expect(style).toContain('width: 160px')
    expect(style.filter((each) => /^(left|top|position: absolute)/.test(each))).toEqual([])
  })
})
