import { describe, expect, test } from 'bun:test'

import { layOut, placeOf, type Box } from '#core-tests/helpers/laid-out'

import { SceneGraph } from '@kalka/scene-graph'

import { computeLayout } from '#core/layout'

const TILE: Box = [40, 20]

test('a frame without auto layout leaves its layers where they are', () => {
  const { size, places } = layOut([90, 90, { layoutMode: 'NONE' }], [[40, 20, { x: 70, y: 35 }]])
  expect([size, ...places]).toEqual([
    [90, 90],
    [70, 35, 40, 20]
  ])
})

test('a layer placed by hand stays there and takes no spacing', () => {
  const byHand: Box = [40, 20, { layoutPositioning: 'ABSOLUTE', x: 150, y: 65 }]
  expect(layOut([300, 90, { itemSpacing: 7 }], [TILE, byHand, TILE]).places).toEqual([
    [0, 0, 40, 20],
    [150, 65, 40, 20],
    [47, 0, 40, 20]
  ])
})

describe('a hidden layer', () => {
  test('keeps its size and takes no room', () => {
    const hidden: Box = [60, 30, { visible: false }]
    const { places } = layOut([300, 90, { itemSpacing: 7 }], [hidden, TILE, hidden, TILE])
    expect(places.map(([x]) => x).filter((_, at) => at % 2 === 1)).toEqual([0, 47])
    expect(places[0].slice(2)).toEqual([60, 30])
    expect(places[2].slice(2)).toEqual([60, 30])
  })

  test('is the same size when it shows again, with its own layout or not', () => {
    const graph = new SceneGraph()
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      width: 1,
      height: 90
    })
    const plain = graph.createNode('RECTANGLE', row.id, { width: 60, height: 30 })
    const set = { layoutMode: 'HORIZONTAL', primaryAxisSizing: 'FIXED', counterAxisSizing: 'FIXED' }
    const inner = graph.createNode('FRAME', row.id, { ...set, width: 50, height: 25 } as never)
    graph.createNode('RECTANGLE', inner.id, { width: 10, height: 10 })
    const last = graph.createNode('RECTANGLE', row.id, { width: 40, height: 20 })

    const seen = [true, false, true].map((visible) => {
      for (const { id } of [plain, inner]) graph.updateNode(id, { visible })
      computeLayout(graph, row.id)
      expect([plain, inner].map((layer) => placeOf(layer).slice(2))).toEqual([
        [60, 30],
        [50, 25]
      ])
      return [last.x, row.width]
    })
    expect(seen).toEqual([
      [110, 150],
      [0, 40],
      [110, 150]
    ])
  })

  test('in an instance closes the gap it leaves', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const dialog = graph.createNode('COMPONENT', page.id, {
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED',
      width: 120,
      height: 1
    })
    for (const height of [25, 60, 15])
      graph.createNode('RECTANGLE', dialog.id, { width: 120, height })
    const instance = graph.createInstance(dialog.id, page.id)
    if (!instance) throw new Error('No instance was made')
    const [, body, footer] = graph.getChildren(instance.id)
    computeLayout(graph, instance.id)
    expect([footer.y, instance.height]).toEqual([85, 100])

    graph.updateNode(body.id, { visible: false })
    computeLayout(graph, instance.id)
    expect([footer.y, instance.height, body.height]).toEqual([25, 40, 60])
  })
})
