import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { nextNumberedName } from '#core/editor/structure/rename'

test('a new layer is numbered past the highest number on its own page', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, { name: 'Group 4' }).id
  graph.createNode('TEXT', frame, { name: 'Group 9' })
  graph.createNode('TEXT', frame, { name: 'Group 12 copy' })
  graph.createNode('TEXT', page, { name: 'Groups 20' })
  const other = graph.addPage('Group 50').id
  graph.createNode('FRAME', other, { name: 'Group 30' })

  expect(nextNumberedName(graph, frame, 'Group')).toBe('Group 10')
  expect(nextNumberedName(graph, other, 'Group')).toBe('Group 31')
  expect(nextNumberedName(graph, page, 'Rectangle')).toBe('Rectangle 1')
})
