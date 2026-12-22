import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { applyDocumentChange, captureDocumentChange } from '#core/editor/history/document-change'

test('taking an edit back leaves none of its frames when it moved in a layer from outside pages', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const loose = graph.createNode('FRAME', graph.rootId, { name: 'Loose' }).id
  const held = graph.createNode('FRAME', loose, { name: 'Held' }).id

  const finish = captureDocumentChange(graph, page)
  const made = graph.createNode('FRAME', page, { name: 'Made' }).id
  graph.insertChildAt(loose, made, 0)
  graph.updateNode(held, { name: 'Renamed' })
  applyDocumentChange(graph, finish(), 'before')

  expect(graph.getNode(made)).toBeUndefined()
  expect(graph.getNode(loose)).toMatchObject({ parentId: graph.rootId, childIds: [held] })
  expect(graph.getNode(held)?.name).toBe('Held')
})
