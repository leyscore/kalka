import { describe, expect, test } from 'bun:test'

import { draw, frame, size, solid, words } from '#dom-css-tests/drawing'
import { exportHTMLBundle, sceneNodeToDesignDocument } from '#dom-css/export/index'
import { createHeadlessCSSRuntime } from '#dom-css/index'
import { compact } from 'es-toolkit/array'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

const INK = [solid(0, 0, 0)]
const ROW: Partial<SceneNode> = {
  ...size(400, 40),
  layoutMode: 'HORIZONTAL',
  primaryAxisSizing: 'FIXED',
  counterAxisSizing: 'FIXED'
}

/** A toolbar of buttons styled alike at different widths, and a title of its own. */
function toolbar(): { graph: SceneGraph; bar: SceneNode } {
  const button = (width: number) =>
    frame('Button', {
      ...ROW,
      ...size(width, 32),
      fills: INK,
      cornerRadius: 6,
      paddingLeft: 12,
      paddingRight: 12
    })
  // Its class is one of the user's own, which generated names leave alone.
  const own = { htmlClasses: ['button'], itemSpacing: 8 }
  const title = words('Title', 'Title', { fontSize: 18 })
  const graph = new SceneGraph()
  const sketch = frame('Toolbar', { ...ROW, ...own }, button(64), button(72), title)
  return { graph, bar: draw(graph, graph.getPages()[0].id, sketch) }
}

async function fragment(options: { shareStyles?: boolean } = {}) {
  const { graph, bar } = toolbar()
  const document = sceneNodeToDesignDocument(graph, bar.id, { includeSourceIds: false })
  return String((await exportHTMLBundle(document, options)).files[0]?.content)
}

/** Every element's declarations once the page's rules and its inline style apply. */
function appliedStyles(html: string): Array<Record<string, string>> {
  const parsed = createHeadlessCSSRuntime().parseHTML(html)
  const rules = new Map<string, Record<string, string>>()
  for (const [, selector, body] of html.matchAll(/\.([\w-]+)\{([^}]*)\}/g))
    rules.set(
      selector ?? '',
      Object.fromEntries(
        (body ?? '').split('; ').map((part) => part.split(': ') as [string, string])
      )
    )
  const styles: Array<Record<string, string>> = []
  const visit = (node: (typeof parsed.children)[number]) => {
    if (node.type === 'text') return
    if (node.tagName !== 'style') {
      const classes = compact((node.attrs.class ?? '').split(' '))
      styles.push(Object.assign({}, ...classes.map((name) => rules.get(name)), node.inlineStyle))
    }
    node.children.forEach(visit)
  }
  parsed.children.forEach(visit)
  return styles
}

describe('styles layers share', () => {
  test('a fragment puts what layers repeat in one class and keeps their sizes inline', async () => {
    const html = await fragment({ shareStyles: true })
    expect(html).toContain('.button-2{')
    expect(html).toContain('<div class="button-2" style="width: 64px; height: 32px">')
    expect(html).toContain('<div class="button-2" style="width: 72px; height: 32px">')
  })

  test('every element ends up with the declarations it had inline', async () => {
    expect(appliedStyles(await fragment({ shareStyles: true }))).toEqual(
      appliedStyles(await fragment({ shareStyles: false }))
    )
  })

  test('without sharing, every declaration stays on its element', async () => {
    const html = await fragment({ shareStyles: false })
    expect(html).not.toContain('<style>')
    expect(html).not.toContain('class="button-2"')
  })

  test('a standalone page keeps no inline style, sizes in classes of their own', async () => {
    const { graph, bar } = toolbar()
    const document = sceneNodeToDesignDocument(graph, bar.id, { includeSourceIds: false })
    const { files } = await exportHTMLBundle(document, { html: 'standalone' })
    const html = String(files[0]?.content)
    expect(html).not.toContain(' style="')
    expect(html).toContain('<div class="button-2 button-3">')
    expect(html).toContain('<div class="button-2 button-4">')
  })

  test('layers named apart share a class named after what they share, not after the first', async () => {
    const graph = new SceneGraph()
    const look = { fills: INK, cornerRadius: 6 }
    const logo = frame('Logo', { ...size(40, 40), ...look, htmlClasses: ['logo'] })
    const header = frame('Header', ROW, logo, frame('Menu', { ...size(80, 40), ...look }))
    const row = draw(graph, graph.getPages()[0].id, header)
    const document = sceneNodeToDesignDocument(graph, row.id, { includeSourceIds: false })
    const { files } = await exportHTMLBundle(document, { html: 'standalone' })
    const html = String(files[0]?.content)
    // Both are boxes: the class they share says so, and the logo's own class reads apart from
    // the class it already carries.
    expect(html).toContain('<div class="logo box logo-box">')
    expect(html).toContain('<div class="box menu">')
    expect(html).not.toContain('logo-2')
  })
})
