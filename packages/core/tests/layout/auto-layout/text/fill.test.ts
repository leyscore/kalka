import { expect, test } from 'bun:test'

import { computeAllLayouts, SceneGraph } from '@kalka/core'

const GAP = 2

/** Lays out a row of texts that fill it, after a square of 20 if it has one. */
function fillRow(width: number, texts: string[], { square = false } = {}) {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width,
    height: 20,
    layoutMode: 'HORIZONTAL',
    itemSpacing: GAP,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'HUG'
  })
  if (square) graph.createNode('RECTANGLE', row.id, { width: 20, height: 20 })
  // A new text is 100 wide, which must not count: it is there to be filled.
  const layers = texts.map((text) =>
    graph.createNode('TEXT', row.id, {
      text,
      fontSize: 12,
      layoutGrow: 1,
      textAutoResize: 'HEIGHT'
    })
  )
  computeAllLayouts(graph)
  return layers
}

test('texts that fill a row share it, however long they are', () => {
  const months = ['Jan', 'February', 'Mar', 'Apr', 'May', 'June']
  const share = (320 + GAP) / months.length - GAP
  const layers = fillRow(320, months)

  // The browser rounds to a sixty-fourth of a pixel.
  for (const [index, { x, width }] of layers.entries()) {
    expect(width).toBeCloseTo(share, 1)
    expect(x).toBeCloseTo(index * (share + GAP), 1)
  }
})

test('a text that fills a row takes what the others leave', () => {
  const [{ x, width }] = fillRow(200, ['September 2026'], { square: true })
  expect(x).toBeCloseTo(22, 3)
  expect(width).toBeCloseTo(178, 3)
})
