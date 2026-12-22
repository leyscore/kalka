import { expect, test } from 'bun:test'

import { recordsOf } from '#fig-tests/helpers/records'

import { SceneGraph } from '@kalka/scene-graph'
import { fractionalPosition } from '@kalka/scene-graph/order-keys'

// Layers of a file are in the order of the keys they have there, which layers made since lack.

function drawFrame(keys: Record<string, string>) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id)
  for (const [name, orderKey] of Object.entries(keys)) {
    const { id } = graph.createNode('RECTANGLE', frame.id, { name })
    graph.editNodeRaw(id, (draft) => {
      draft.source = { ...structuredClone(draft.source), orderKey }
    })
  }
  return { graph, frame }
}

test('a layer put before those of the file comes first, and few of them change keys', () => {
  const { graph, frame } = drawFrame({ A: '!', B: '"', C: '#' })
  const added = graph.createNode('RECTANGLE', frame.id, { name: 'Added' })
  const others = frame.childIds.filter((id) => id !== added.id)
  graph.setNodeFieldsRaw(frame.id, { childIds: [added.id, ...others] })

  const [, ...records] = recordsOf(graph, frame.id)
  const keys = records.map(({ parentIndex }) => parentIndex?.position ?? '')
  expect(records.map(({ name }) => name)).toEqual(['Added', 'A', 'B', 'C'])
  expect(new Set(keys).size).toBe(4)
  expect(keys).toEqual(keys.toSorted((a, b) => (a < b ? -1 : 1)))
  // No key comes before "!", so A had to leave it.
  expect(keys.slice(2)).toEqual(['"', '#'])
})

// Styles and variables join the layers of a page from elsewhere, with keys that could be the same.
test('the layers of a page are numbered whatever their keys', () => {
  const { graph } = drawFrame({})
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id)
  graph.editNodeRaw(node.id, (draft) => {
    draft.source = { ...structuredClone(draft.source), orderKey: 'z' }
  })
  const [{ parentIndex }] = recordsOf(graph, node.id)
  expect(parentIndex?.position).toBe(fractionalPosition(0))
})
