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
