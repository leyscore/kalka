import { expect, test } from 'bun:test'

import { add, box } from '#core-tests/helpers/sketch'

import { symbolDataOf } from '@kalka/fig/instance-overrides'
import { rescaleNodeTree, SceneGraph, setInstanceOverride } from '@kalka/scene-graph'

import { savedRecords } from '../roundtrip/reopen'

test('a scaled instance says what size and padding it has before it is scaled', async () => {
  const graph = new SceneGraph()
  const component = add(graph, 'COMPONENT', 'Icon', box(0, 0, 100, 100))
  const placed = graph.createInstance(component.id, graph.getPages()[0].id)
  if (!placed) throw new Error('No instance')
  rescaleNodeTree(graph, placed.id, 0.5)
  const own = { width: 16, height: 16, paddingLeft: 10 }
  graph.updateNode(placed.id, own)
  for (const field of ['width', 'height', 'paddingLeft'] as const)
    setInstanceOverride(placed.instanceOverrides, placed.id, placed.id, field, own[field])

  const saved = (await savedRecords(graph)).find(({ type }) => type === 'INSTANCE')
  const symbol = saved && symbolDataOf(saved)
  expect(saved?.size).toEqual({ x: 16, y: 16 })
  expect(symbol?.uniformScaleFactor).toBe(0.5)
  // The change is to the instance itself, which goes by the id of its component.
  const guidPath = { guids: [symbol?.symbolID] }
  expect<unknown[]>(symbol?.symbolOverrides ?? []).toContainEqual({
    guidPath,
    size: { x: 32, y: 32 },
    stackHorizontalPadding: 20
  })
})
