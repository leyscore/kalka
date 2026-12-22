import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A room at 100, 40 with a shelf at 7, 9 in it and a book at 2, 3 on the shelf. */
function room() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const size = { width: 90, height: 60 }
  const walls = graph.createNode('FRAME', page.id, { ...size, x: 100, y: 40 })
  const shelf = graph.createNode('FRAME', walls.id, { ...size, x: 7, y: 9 })
  const book = graph.createNode('RECTANGLE', shelf.id, { width: 5, height: 8, x: 2, y: 3 })
  return { graph, page, walls, shelf, book }
}

describe('where a layer is on its page', () => {
  test('adds up the positions of the frames around it', () => {
    const { graph, walls, shelf, book } = room()
    expect([walls, shelf, book].map(({ id }) => graph.getAbsolutePosition(id))).toEqual([
      { x: 100, y: 40 },
      { x: 107, y: 49 },
      { x: 109, y: 52 }
    ])
  })

  test('follows a frame that moves', () => {
    const { graph, walls, book } = room()
    graph.getAbsolutePosition(book.id)
    graph.updateNode(walls.id, { x: 0, y: -40 })
    expect(graph.getAbsolutePosition(book.id)).toEqual({ x: 9, y: -28 })
  })

  test('does not change when it moves to another frame', () => {
    const { graph, page, book } = room()
    const before = { ...graph.getAbsolutePosition(book.id) }
    const box = graph.createNode('FRAME', page.id, { x: 500, y: 600, width: 50, height: 50 })
    graph.reparentNode(book.id, box.id)
    expect(graph.getAbsolutePosition(book.id)).toEqual(before)
    expect([book.x, book.y]).toEqual([-391, -548])
  })
})

describe('the position found last', () => {
  test.each([
    ['its name', { name: 'Atlas' }],
    ['its fills', { fills: [] }],
    ['its strokes', { strokes: [] }],
    ['its effects', { effects: [] }],
    ['its opacity', { opacity: 0.4 }],
    ['whether it shows', { visible: false }],
    ['a plugin’s note', { pluginData: [{ pluginId: 'shop', key: 'shelf', value: '3' }] }]
  ] satisfies [string, Partial<SceneNode>][])(
    'is given again after a change of %s',
    (_, changes) => {
      const { graph, book } = room()
      const found = graph.getAbsolutePosition(book.id)
      graph.updateNode(book.id, changes)
      expect(graph.getAbsolutePosition(book.id)).toBe(found)
    }
  )

  test.each([
    ['its position', 'book', { x: 30 }],
    ['its rotation', 'book', { rotation: 20 }],
    ['the alignment around it', 'shelf', { primaryAxisAlign: 'CENTER' }],
    ['the spacing around it', 'shelf', { itemSpacing: 6 }]
  ] satisfies [string, 'book' | 'shelf', Partial<SceneNode>][])(
    'is worked out again after a change of %s',
    (_, layer, changes) => {
      const { graph, ...layers } = room()
      const found = graph.getAbsolutePosition(layers.book.id)
      graph.updateNode(layers[layer].id, changes)
      expect(graph.getAbsolutePosition(layers.book.id)).not.toBe(found)
    }
  )

  test('is worked out again once forgotten', () => {
    const { graph, book } = room()
    const found = graph.getAbsolutePosition(book.id)
    graph.clearAbsPosCache()
    const again = graph.getAbsolutePosition(book.id)
    expect(again).toEqual(found)
    expect(again).not.toBe(found)
  })
})
