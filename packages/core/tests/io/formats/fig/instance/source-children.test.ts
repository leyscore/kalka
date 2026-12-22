import { expect, test } from 'bun:test'

import { instanceRecord, record } from '#core-tests/helpers/fig/records'

import { FigmaAPI } from '@kalka/core'
import {
  interpretComponent,
  interpretInstance,
  linkInstanceSourceChildren,
  mapInstanceSourceChildren,
  materializeInstance,
  type InstanceOccurrence
} from '@kalka/fig/instance-overrides'
import { SceneGraph } from '@kalka/scene-graph'

import { named, reopen } from '../roundtrip/reopen'

type Placed = ReturnType<typeof materializeInstance>

// The outer component has the inner one twice, so the same label is in it at two places.
const RECORDS = [
  record(1, 'SYMBOL'),
  record(2, 'TEXT', { textData: { characters: 'Label' } }, 1),
  record(3, 'SYMBOL'),
  instanceRecord(4, 1, {}, 3),
  instanceRecord(5, 1, {}, 3),
  instanceRecord(6, 3)
]

test('two instances of one component inside another are told apart, and their labels not', async () => {
  const graph = new SceneGraph()
  const components = new Map<string, { occurrence: InstanceOccurrence; materialized: Placed }>()
  const place = (occurrence: InstanceOccurrence) => {
    const sourceChildren = mapInstanceSourceChildren(occurrence, components)
    const ids = [...components].map(([id, { materialized }]): [string, string] => [
      id,
      materialized.root.id
    ])
    const placed = materializeInstance(graph, graph.getPages()[0].id, occurrence, new Map(ids), {
      sourceChildren
    })
    return { placed, sourceChildren }
  }
  for (const id of ['1:1', '1:3']) {
    const occurrence = interpretComponent(RECORDS, id)
    components.set(id, { occurrence, materialized: place(occurrence).placed })
  }

  const occurrence = interpretInstance(RECORDS, '1:6')
  const { placed, sourceChildren } = place(occurrence)
  const [left, right] = occurrence.children
  expect(sourceChildren.get(left)).not.toBe(sourceChildren.get(right))
  expect(sourceChildren.get(left.children[0])).toBe(sourceChildren.get(right.children[0]))

  const { root, nodes } = placed
  const layers = () =>
    graph.getChildren(root.id).map(({ id, childIds }) => ({ id, childIds: [...childIds] }))
  const before = layers()
  expect(before.map(({ childIds }) => childIds.length)).toEqual([1, 1])
  linkInstanceSourceChildren(occurrence, placed, components)
  graph.syncInstances(components.get('1:3')?.materialized.root.id ?? '')
  expect(layers()).toEqual(before)

  const api = new FigmaAPI(graph)
  for (const [text, { children }] of Object.entries({ Left: left, Right: right }))
    api.wrapNode(nodes.get(children[0])?.id ?? '').characters = text
  graph.updateNode(root.id, { name: 'Pair' })
  const reopened = await reopen(graph)
  const labels = reopened
    .getChildren(named(reopened, 'Pair').id)
    .flatMap(({ id }) => reopened.getChildren(id).map(({ text }) => text))
  expect(labels).toEqual(['Left', 'Right'])
})
