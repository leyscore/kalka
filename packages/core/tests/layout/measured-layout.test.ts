import { expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'

import { SceneGraph } from '@kalka/core'
import { applyMeasuredLayout } from '@kalka/core/layout'

test('a box the browser rounded down to its 1/64 pixel grid leaves the layer where it is', () => {
  const graph = new SceneGraph()
  const { id } = graph.createNode('LINE', graph.getPages()[0].id, { y: 49.73432, width: 104 })
  const measure = (y: number) =>
    applyMeasuredLayout(graph, new Map([[id, { x: 0, y, width: 104, height: 0 }]]))

  measure(49.71869)
  expect(getNodeOrThrow(graph, id).y).toBe(49.73432)

  measure(50.2)
  expect(getNodeOrThrow(graph, id).y).toBe(50.2)
})
