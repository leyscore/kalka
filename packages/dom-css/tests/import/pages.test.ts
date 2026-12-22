import { describe, expect, test } from 'bun:test'

import { browserHTMLToSceneGraph, type JSXElementProps } from '#dom-css/browser'
import {
  compileTailwindCSS,
  createHeadlessCSSRuntime,
  htmlToDesignDocument,
  htmlToSceneGraph,
  jsx,
  jsxToDesignDocument,
  jsxToSceneGraph,
  sceneGraphToDesignDocument,
  serializeHTML,
  tailwindHTMLToSceneGraph,
  tailwindJSXToSceneGraph
} from '#dom-css/index'

import { elementAt, layerAt } from '../layers'

const runtime = createHeadlessCSSRuntime()

const receiptCSS = `
  .receipt { display: flex; flex-direction: column; gap: 12px; width: 300px; height: 180px;
    padding: 24px; border: 1px solid #ccd; border-radius: 16px; background: white;
    box-shadow: 0 8px 24px #0003; }
  .receipt .total { font-size: 26px; font-weight: 700; color: #012; }
  .note { font-size: 14px; }
`

describe('a page and its stylesheet', () => {
  const receipt = `
    <article class="receipt">
      <h1 class="total">42 euros</h1>
      <p class="note">Paid by card.</p>
    </article>
  `

  test('give elements that hold their computed styles', async () => {
    const document = await htmlToDesignDocument(receipt, { cssText: receiptCSS, runtime })

    expect(elementAt(document, 0).computedStyle).toMatchObject({
      width: '300px',
      'border-radius': '16px'
    })
  })

  test('give layers, which write the page again', async () => {
    const graph = await htmlToSceneGraph(receipt, { cssText: receiptCSS, runtime })

    expect(layerAt(graph, 0)).toMatchObject({
      type: 'FRAME',
      width: 300,
      height: 180,
      layoutMode: 'VERTICAL',
      itemSpacing: 12,
      paddingLeft: 24,
      fills: [{ type: 'SOLID' }],
      strokes: [{ weight: 1 }],
      effects: [{ type: 'DROP_SHADOW', radius: 24 }]
    })
    expect(layerAt(graph, 0, 0)).toMatchObject({
      type: 'TEXT',
      fontSize: 26,
      fills: [{ type: 'SOLID' }]
    })
    expect(layerAt(graph, 0, 1)).toMatchObject({ type: 'TEXT', fontSize: 14 })

    const html = serializeHTML(sceneGraphToDesignDocument(graph))
    for (const kept of ['42 euros', 'Paid by card.', 'box-shadow']) expect(html).toContain(kept)
  })

  test('controls become frames, a button and a badge around their text', async () => {
    const graph = await htmlToSceneGraph(
      `<dialog open>
        <input value="ada@example.com">
        <button>Invite</button>
        <span class="count">3</span>
      </dialog>`,
      {
        runtime,
        cssText: `
          dialog { display: flex; flex-direction: column; gap: 16px; width: 360px;
            min-width: 320px; max-width: 420px; padding: 0 32px; }
          input { width: 312px; height: 40px; border-radius: 8px; }
          button { display: inline-flex; align-items: center; justify-content: center; }
          .count { display: inline-flex; align-items: center; border-radius: 9999px;
            background: gold; }
        `
      }
    )

    expect(layerAt(graph, 0)).toMatchObject({
      type: 'FRAME',
      width: 360,
      minWidth: 320,
      maxWidth: 420,
      itemSpacing: 16,
      paddingLeft: 32
    })
    expect(layerAt(graph, 0, 0)).toMatchObject({
      type: 'FRAME',
      width: 312,
      height: 40,
      cornerRadius: 8
    })
    expect(layerAt(graph, 0, 1)).toMatchObject({
      type: 'FRAME',
      layoutMode: 'HORIZONTAL',
      primaryAxisAlign: 'CENTER',
      counterAxisAlign: 'CENTER'
    })
    expect(layerAt(graph, 0, 1, 0).type).toBe('TEXT')
    expect(layerAt(graph, 0, 2)).toMatchObject({
      type: 'FRAME',
      layoutMode: 'HORIZONTAL',
      counterAxisAlign: 'CENTER',
      cornerRadius: 9999
    })
    expect(layerAt(graph, 0, 2, 0).type).toBe('TEXT')
  })
})

describe('a page on its own', () => {
  test('is styled by the stylesheets in it, which are no layers', async () => {
    const graph = await htmlToSceneGraph(
      `<!doctype html>
      <html>
        <head><style>.fee { display: flex; gap: 10px; width: 280px; padding: 20px; }</style></head>
        <body><p class="fee"><b>12 euros</b></p></body>
      </html>`,
      { runtime }
    )

    expect(graph.getChildren(layerAt(graph).id)).toHaveLength(1)
    expect(layerAt(graph, 0)).toMatchObject({
      type: 'FRAME',
      name: 'fee',
      width: 280,
      itemSpacing: 10,
      paddingLeft: 20
    })
  })

  test('has a text layer for each line, named after all of it, and hidden as it is', async () => {
    const title = 'Des sites qui se construisent seuls, page après page'
    const graph = await htmlToSceneGraph(
      `<div><h1>${title}</h1><p style="visibility: hidden">Later</p></div>`,
      { runtime }
    )

    expect(graph.nodesOfType('TEXT').map(({ name, visible }) => ({ name, visible }))).toEqual([
      { name: title, visible: true },
      { name: 'Later', visible: false }
    ])
  })

  test('has round layers whole, whether or not their size is one in pixels', async () => {
    const graph = await htmlToSceneGraph(
      ['inset:0', 'padding:40px', 'width:64px;height:64px']
        .map((size) => `<button style="${size};border-radius:50%;background:teal"></button>`)
        .join('')
    )

    expect([0, 1, 2].map((index) => layerAt(graph, index).cornerRadius)).toEqual([9999, 9999, 32])
  })

  test('is not even read once the caller has given up', async () => {
    const signal = AbortSignal.abort()

    await expect(browserHTMLToSceneGraph('<p>Late</p>', { signal })).rejects.toHaveProperty(
      'name',
      'AbortError'
    )
  })
})

describe('Tailwind classes', () => {
  const column = 'flex flex-col gap-3 w-72 h-44 p-6 rounded-xl bg-white'
  const columnFields = {
    type: 'FRAME',
    width: 288,
    height: 176,
    layoutMode: 'VERTICAL',
    itemSpacing: 12,
    paddingTop: 24,
    cornerRadius: 12,
    fills: [{ type: 'SOLID' }]
  } as const

  test('compile to a rule each, over the theme variables they read', async () => {
    const css = await compileTailwindCSS(column.split(' '))

    for (const part of ['.flex', '.w-72', '.p-6', '--spacing']) expect(css).toContain(part)
  })

  test('come with the CSS of the caller', async () => {
    const css = await compileTailwindCSS(['w-72'], { css: '.total { color: teal; }' })

    expect(css).toMatch(/\.total\s*\{\s*color: teal;/)
    expect(css).toContain('.w-72')
  })

  test('are resolved to pixels', async () => {
    const document = await htmlToDesignDocument(`<section class="${column}"></section>`, {
      cssText: await compileTailwindCSS(column.split(' ')),
      runtime
    })

    expect(elementAt(document, 0).computedStyle).toMatchObject({
      width: '288px',
      'padding-top': '24px'
    })
  })

  test('style the layers of HTML and of JSX alike', async () => {
    const classes = column.split(' ')
    const html = await tailwindHTMLToSceneGraph(
      `<article class="${column}"><h1>Trips</h1></article>`,
      classes,
      { runtime }
    )
    const written = await tailwindJSXToSceneGraph(
      jsx('article', { class: column, children: jsx('h1', { children: 'Trips' }) }),
      classes,
      { runtime }
    )

    expect(layerAt(html, 0)).toMatchObject(columnFields)
    expect(layerAt(written, 0)).toMatchObject(columnFields)
  })

  test('lay out a bar, a pill and a field', async () => {
    const bar = 'flex h-12 w-96 items-center justify-between rounded-xl'
    const pill = 'inline-flex h-6 items-center justify-center'
    const field = 'h-10 w-80 rounded-md border border-slate-300 px-3'
    const graph = await tailwindHTMLToSceneGraph(
      `<nav class="${bar}"><b>Trips</b><span class="${pill}">New</span></nav>
       <input class="${field}" value="Lisbon">`,
      [bar, pill, field].join(' ').split(' '),
      { runtime }
    )

    expect(layerAt(graph, 0)).toMatchObject({
      type: 'FRAME',
      width: 384,
      height: 48,
      layoutMode: 'HORIZONTAL',
      primaryAxisAlign: 'SPACE_BETWEEN',
      counterAxisAlign: 'CENTER',
      cornerRadius: 12
    })
    expect(layerAt(graph, 0, 1)).toMatchObject({
      type: 'FRAME',
      height: 24,
      layoutMode: 'HORIZONTAL',
      primaryAxisAlign: 'CENTER',
      counterAxisAlign: 'CENTER'
    })
    expect(layerAt(graph, 1)).toMatchObject({
      type: 'FRAME',
      width: 320,
      height: 40,
      paddingLeft: 12,
      cornerRadius: 6,
      strokes: [{ weight: 1 }]
    })
  })
})

describe('JSX', () => {
  const receipt = jsx('article', {
    class: 'receipt',
    style: { minWidth: '280px' },
    children: jsx('h1', { class: 'total', children: '42 euros' })
  })

  test('gives elements, their style names written as in CSS', async () => {
    expect(elementAt(await jsxToDesignDocument(receipt), 0)).toMatchObject({
      tagName: 'article',
      attrs: { class: 'receipt' },
      inlineStyle: { 'min-width': '280px' },
      children: [{ tagName: 'h1' }]
    })
  })

  test('calls the components in it, and takes a style written as CSS', async () => {
    const Total = ({ children }: JSXElementProps) => jsx('h1', { class: 'total', children })
    const document = await jsxToDesignDocument(
      jsx('article', {
        'data-id': 'r1',
        children: [
          jsx(Total, { children: '42 euros' }),
          jsx('p', { style: 'font-size: 14px; line-height: 20px', children: 'Paid.' })
        ]
      })
    )

    expect(elementAt(document, 0).attrs).toEqual({ 'data-id': 'r1' })
    expect(elementAt(document, 0, 0)).toMatchObject({ tagName: 'h1', attrs: { class: 'total' } })
    expect(elementAt(document, 0, 1).inlineStyle).toEqual({
      'font-size': '14px',
      'line-height': '20px'
    })
    expect(serializeHTML(document)).toContain('Paid.')
  })

  test('is styled by a stylesheet on its way to layers', async () => {
    const graph = await jsxToSceneGraph(receipt, { cssText: receiptCSS, runtime })

    expect(layerAt(graph, 0)).toMatchObject({
      type: 'FRAME',
      width: 300,
      height: 180,
      paddingLeft: 24
    })
  })
})
