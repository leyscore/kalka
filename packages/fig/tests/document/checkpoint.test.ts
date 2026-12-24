import { describe, expect, test } from 'bun:test'

import { documentOf, idOf, layer } from '#fig-tests/helpers/records'
import { checkpointComponent, restoreComponentCheckpoint } from '#fig/document/component/checkpoint'
import { interpretComponent } from '#fig/instance-overrides/interpret'
import { materializeInstance } from '#fig/instance-overrides/materialize-instance'

import { SceneGraph } from '@kalka/scene-graph'

// A checkpoint says which layer each record of a component became, to go on from there after the
// document was saved and opened again.
function drawLabel() {
  const text = layer('TEXT', { textData: { characters: 'Save' } })
  const component = layer('SYMBOL', {}, [text])
  const occurrence = interpretComponent(documentOf([component]), idOf(component))
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const materialized = materializeInstance(graph, pageId, occurrence, new Map())
  const checkpoint = checkpointComponent({ occurrence, materialized })
  const [label] = graph.getChildren(materialized.root.id)
  return { text, occurrence, graph, checkpoint, label }
}

test('a component is found again from its checkpoint, with the edits made since', () => {
  const { text, occurrence, graph, checkpoint, label } = drawLabel()
  expect(checkpoint.nodes[1].path).toEqual([idOf(text)])
  graph.updateNode(label.id, { text: 'Send' })

  const { materialized } = restoreComponentCheckpoint(
    graph,
    occurrence,
    structuredClone(checkpoint)
  )
  expect(materialized.nodes.get(occurrence.children[0])).toBe(label)
  expect(label.text).toBe('Send')
})

test('a component can have lost a layer since its checkpoint', () => {
  const { occurrence, graph, checkpoint, label } = drawLabel()
  graph.deleteNode(label.id)
  checkpoint.nodes.pop()
  expect(() => restoreComponentCheckpoint(graph, occurrence, checkpoint)).not.toThrow()
})

describe('a checkpoint is refused, and nothing changes, when', () => {
  type Checkpoint = ReturnType<typeof drawLabel>['checkpoint']
  test.each<[string, (checkpoint: Checkpoint) => unknown]>([
    ['it has a layer twice', ({ nodes }) => nodes.push(nodes[1])],
    ['a layer is of no record', ({ nodes }) => (nodes[1].path = ['nowhere'])],
    ['a layer is of another component', ({ nodes }) => (nodes[1].mainComponentId = 'other')],
    ['its root is a layer inside', (all) => (all.rootId = all.nodes[1].nodeId)]
  ])('%s', (_what, spoil) => {
    const { occurrence, graph, checkpoint } = drawLabel()
    const before = structuredClone([...graph.nodeEntries()])
    spoil(checkpoint)
    expect(() => restoreComponentCheckpoint(graph, occurrence, checkpoint)).toThrow()
    expect([...graph.nodeEntries()]).toEqual(before)
  })
})
