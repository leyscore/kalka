import { expect, test } from 'bun:test'

import { SceneGraph, withIcon } from '@kalka/scene-graph'

import { LabelCache } from '#core/canvas/labels/cache'

test('icons on the page go untitled, while frames beside them keep their names', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, { name: 'Card', width: 200, height: 100 })
  const icon = graph.createNode('FRAME', pageId, { name: 'cat', x: 300, width: 24, height: 24 })
  graph.updateNode(icon.id, { pluginData: withIcon(icon, { name: 'mdi:cat' }) })

  const cache = new LabelCache()
  cache.update(graph, pageId)

  expect(cache.getAllFrames().map(({ nodeId }) => nodeId)).toEqual([frame.id])
})

test('labels are found in drawing order wherever they are nested', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const section = graph.createNode('SECTION', pageId).id
  const inner = graph.createNode('SECTION', section).id
  const titled = graph.createNode('FRAME', inner).id
  const frame = graph.createNode('FRAME', pageId).id
  const nestedFrame = graph.createNode('FRAME', frame).id
  const set = graph.createNode('COMPONENT_SET', nestedFrame).id
  const variant = graph.createNode('COMPONENT', set).id
  const hidden = graph.createNode('FRAME', pageId, { visible: false }).id
  graph.createNode('COMPONENT_SET', hidden)
  const otherPage = graph.addPage('Other').id
  graph.createNode('COMPONENT', otherPage)

  const cache = new LabelCache()
  cache.update(graph, pageId)

  const found = (kind: 'section' | 'component' | 'frame') => cache.layers(kind, graph)
  expect(found('section')).toEqual([
    { nodeId: section, nested: false },
    { nodeId: inner, nested: true }
  ])
  expect(found('frame').map(({ nodeId }) => nodeId)).toEqual([titled, frame])
  expect(cache.getAllComponentSets().map(({ nodeId }) => nodeId)).toEqual([set])
  expect(found('component').map(({ nodeId }) => nodeId)).toEqual([variant])
})
