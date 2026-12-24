import { expect, test } from 'bun:test'

import { add, box, solid } from '#core-tests/helpers/sketch'

import { SceneGraph } from '@kalka/scene-graph'

import { named, reopen } from '../roundtrip/reopen'

/** A card and an instance of it, read from a file: the layer in each. */
async function openCard() {
  const drawn = new SceneGraph()
  const card = add(drawn, 'COMPONENT', 'Card', box(0, 0, 100, 50))
  add(drawn, 'RECTANGLE', 'Surface', { ...box(0, 0, 100, 50), fills: [solid(1, 0, 0)] }, card)
  drawn.createInstance(card.id, drawn.getPages()[0].id, { name: 'Placed', x: 200 })
  const graph = await reopen(drawn)
  const [original, copy] = ['Card', 'Placed'].map(
    (name) => graph.getChildren(named(graph, name).id)[0]
  )
  expect(copy.componentId).toBe(original.id)
  return { graph, original, copy }
}

// Design kits have a great many instances, which would fill the memory with equal lists.
test('a layer in an instance shares the lists it has in common with its component', async () => {
  const { original, copy } = await openCard()
  for (const field of ['fills', 'effects'] as const) expect(copy[field]).toBe(original[field])
  for (const field of ['source', 'instanceOverrides'] as const)
    expect(copy[field]).not.toBe(original[field])
})

test('changing what is shared in the instance does not change the component', async () => {
  const { graph, original, copy } = await openCard()
  const before = structuredClone(original)
  const blue = [solid(0, 0, 1)]
  graph.updateNode(copy.id, { fills: blue })
  expect(graph.getNode(copy.id)?.fills).toEqual(blue)
  expect(graph.getNode(original.id)).toEqual(before)
})
