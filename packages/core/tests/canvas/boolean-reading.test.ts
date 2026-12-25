import { expect, test } from 'bun:test'

import { canMakeBooleanSourceNode } from '@kalka/core/canvas'
import { SceneGraph } from '@kalka/scene-graph'

test('a menu reads only so many layers to tell whether a selection makes a path', () => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id)
  for (let index = 0; index < 5; index++) graph.createNode('RECTANGLE', frame.id)
  // Sections never make a path: the whole check finds this one, a short one takes it to pass.
  graph.createNode('SECTION', frame.id)

  expect(canMakeBooleanSourceNode(frame, graph)).toBe(false)
  expect(canMakeBooleanSourceNode(frame, graph, { left: 7 })).toBe(false)
  const reading = { left: 3 }
  expect(canMakeBooleanSourceNode(frame, graph, reading)).toBe(true)
  expect(reading.left).toBe(0)
})
