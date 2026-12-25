import { expect, test } from 'bun:test'

import { htmlToSceneGraph } from '@kalka/dom-css'

/** The first layer HTML makes where no browser measures it. */
async function layer(html: string, windowWidth?: number) {
  const graph = await htmlToSceneGraph(html, { compute: { windowWidth } })
  const [first] = graph.getPages().flatMap((page) => graph.getChildren(page.id))
  return { first, children: graph.getChildren(first.id) }
}

test('a flex box with no size follows its content', async () => {
  const { first } = await layer(
    '<div style="display:flex;flex-direction:column;width:300px"><p>A</p></div>'
  )
  expect(first).toMatchObject({ primaryAxisSizing: 'HUG', counterAxisSizing: 'FIXED', width: 300 })
})

test('blocks stack, as wide as what they are in', async () => {
  const { first, children } = await layer(
    '<div style="width:300px"><section><p>A</p></section><section><p>B</p></section></div>'
  )
  expect(first).toMatchObject({ layoutMode: 'VERTICAL', primaryAxisSizing: 'HUG' })
  for (const child of children) expect(child.layoutAlignSelf).toBe('STRETCH')
})

test('words and what stands among them go in a row', async () => {
  const { first } = await layer('<div>Loose <b style="padding:2px">bold</b></div>')
  expect(first).toMatchObject({ layoutMode: 'HORIZONTAL', counterAxisSizing: 'HUG' })
})

test('a page as wide as the window it is read in', async () => {
  const { first } = await layer('<main><h1>A</h1><p>B</p></main>', 1200)
  expect(first).toMatchObject({ width: 1200, counterAxisSizing: 'FIXED' })
})

test.each([
  ['<p style="font: 700 32px/1.25 Inter, sans-serif">A</p>', { fontSize: 32, lineHeight: 40 }],
  ['<p style="font: 700 32px/1.25 Inter, sans-serif">A</p>', { fontFamily: 'Inter' }],
  ['<p style="font: italic bold 20px \'DM Sans\'">A</p>', { italic: true, fontWeight: 700 }],
  ['<p style="font: italic bold 20px \'DM Sans\'">A</p>', { fontSize: 20, fontFamily: 'DM Sans' }],
  ['<p style="font-size: var(--title)">A</p>', { fontSize: 28 }],
  ['<p style="font-size: var(--none, var(--title))">A</p>', { fontSize: 28 }],
  ['<p style="font-size: var(--loop, 18px)">A</p>', { fontSize: 14 }],
  ['<p style="--title: 40px; font: 400 var(--title) Inter">A</p>', { fontSize: 40 }],
  ['<p class="lead">A</p>', { fontSize: 21, fontWeight: 400 }]
])('%s has its text style', async (html, style) => {
  const css = `:root { --title: var(--large); --large: 28px; --loop: var(--loop) }
    p { font-weight: 700 }
    .lead { font: 21px Inter }`
  const graph = await htmlToSceneGraph(html, { cssText: css })
  const [text] = graph.getPages().flatMap((page) => graph.getChildren(page.id))
  expect(text).toMatchObject({ type: 'TEXT', ...style })
})

test('children take the text style a font sets around them', async () => {
  const { children } = await layer('<div style="font: italic 32px Inter"><p>A</p><p>B</p></div>')
  for (const child of children) expect(child).toMatchObject({ fontSize: 32, italic: true })
})

test('an SVG is a drawing of its own size', async () => {
  const { children } = await layer('<div><svg width="40" viewBox="0 0 20 10"><rect /></svg></div>')
  expect(children[0]).toMatchObject({ width: 40, height: 20, childIds: [] })
  expect(children[0]?.fills[0]?.type).toBe('IMAGE')
})

test('what a page starts with closed is hidden', async () => {
  const { children } = await layer(
    '<div><details><summary>Q</summary><p>A</p></details><dialog><p>D</p></dialog></div>'
  )
  expect(children.map(({ visible }) => visible)).toEqual([true, false])
})
