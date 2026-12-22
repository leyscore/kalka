import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { lockNodeWrites } from '@kalka/scene-graph'

// The app runs without the lock, and only then does a layer grow its child list in place.
beforeEach(() => lockNodeWrites(false))
afterEach(() => lockNodeWrites())

test.each(['FRAME', 'SECTION'] as const)(
  'undoing and redoing everything puts one copy of each layer back in a drawn %s',
  (type) => {
    const { createShape, graph, redoAction, undoAction } = createEditor()
    const container = createShape(type, 0, 0, 200, 200)
    const inside = createShape('RECTANGLE', 10, 10, 50, 50, container)
    const deeper = createShape('FRAME', 80, 80, 50, 50, container)
    const deepest = createShape('TEXT', 0, 0, 10, 10, deeper)

    for (let round = 0; round < 2; round++) {
      for (let step = 0; step < 4; step++) undoAction()
      expect(graph.hasNode(container)).toBe(false)
      redoAction()
      expect(graph.getNode(container)?.childIds).toEqual([])
      for (let step = 0; step < 3; step++) redoAction()
      expect(graph.getNode(container)?.childIds).toEqual([inside, deeper])
      expect(graph.getNode(deeper)?.childIds).toEqual([deepest])
    }
  }
)

test('redoing Wrap in auto layout puts one copy of each layer back in the frame', () => {
  const { createShape, graph, redoAction, select, undoAction, wrapInAutoLayout } = createEditor()
  const layers = [createShape('RECTANGLE', 0, 0, 10, 10), createShape('RECTANGLE', 20, 0, 10, 10)]
  select(layers)
  wrapInAutoLayout()
  const [frame] = graph.getPages()[0].childIds

  for (let round = 0; round < 2; round++) {
    undoAction()
    expect(graph.getPages()[0].childIds).toEqual(layers)
    redoAction()
    expect(graph.getNode(frame)).toMatchObject({ childIds: layers, width: 30 })
  }
})
