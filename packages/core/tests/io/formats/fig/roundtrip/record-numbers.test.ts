import { beforeAll, expect, test } from 'bun:test'

import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

import { reopen } from './reopen'

beforeAll(initCodec)

const outline = (graph: SceneGraph, id: string): unknown[] =>
  graph.getChildren(id).map((node) => [node.name, ...outline(graph, node.id)])

// The file finds a layer by its number: two with one number would reopen as one.
test.each([
  ['two layers copied from one in Figma', '1:94', 2],
  ['three', '1:500', 3],
  ['layers numbered like the document itself', '0:94', 2]
])('%s all reopen', async (_what, id, count) => {
  const graph = new SceneGraph()
  const names = Array.from({ length: count }, (_, index) => `Copy ${index}`)
  for (const name of names) {
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, { name })
    graph.setNodeFieldsRaw(node.id, { source: { ...node.source, id, format: 'fig' } })
  }
  const reopened = await reopen(graph)

  expect(outline(reopened, reopened.getPages()[0].id)).toEqual(names.map((name) => [name]))
})

test('a duplicate has no number of its own yet, and reopens beside the original or on another page', async () => {
  const graph = new SceneGraph()
  const [first] = graph.getPages()
  const card = graph.createNode('FRAME', first.id, { name: 'Card' })
  graph.createNode('TEXT', card.id, { name: 'Title', text: 'Hello' })
  graph.setNodeFieldsRaw(card.id, { source: { ...card.source, id: '1:200', format: 'fig' } })
  const beside = graph.cloneTree(card.id, first.id)
  const moved = graph.cloneTree(card.id, first.id)
  if (!beside || !moved) throw new Error('Not duplicated')
  expect([beside.source.id, moved.source.id]).toEqual([null, null])
  graph.reparentNode(moved.id, graph.addPage('Second').id)

  const reopened = await reopen(graph)

  const [firstPage, secondPage] = reopened.getPages()
  expect(secondPage.name).toBe('Second')
  expect(outline(reopened, firstPage.id)).toEqual([
    ['Card', ['Title']],
    ['Card', ['Title']]
  ])
  expect(outline(reopened, secondPage.id)).toEqual([['Card', ['Title']]])
})
