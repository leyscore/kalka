import { afterEach, beforeEach, expect, test } from 'bun:test'

import { lockNodeWrites, SceneGraph } from '@kalka/scene-graph'

// The app runs without the test lock, whose frozen lists hide a list changed in place.
beforeEach(() => lockNodeWrites(false))
afterEach(() => lockNodeWrites())

test('a kept copy of a layer does not see the children added after it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id)
  const kept = { ...frame }

  const text = graph.createNode('TEXT', frame.id)
  const shape = graph.createNode('RECTANGLE', page.id)
  graph.insertChildAt(shape.id, frame.id, 0)

  expect(kept.childIds).toEqual([])
  expect(graph.getNode(frame.id)?.childIds).toEqual([shape.id, text.id])
})

test('undoing a filled frame and redoing it gives each child once', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = { ...graph.createNode('FRAME', page.id) }
  const text = { ...graph.createNode('TEXT', frame.id) }

  graph.deleteNode(text.id)
  graph.deleteNode(frame.id)
  graph.createNode(frame.type, page.id, frame)
  graph.createNode(text.type, frame.id, text)

  expect(graph.getNode(frame.id)?.childIds).toEqual([text.id])
})
