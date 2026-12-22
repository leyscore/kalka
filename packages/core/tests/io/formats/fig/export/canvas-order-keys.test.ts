import { expect, test } from 'bun:test'

import { add } from '#core-tests/helpers/sketch'

import { guidToString } from '@kalka/kiwi/fig/guid'
import { SceneGraph } from '@kalka/scene-graph'

import { savedRecords } from '../roundtrip/reopen'

// Records come in no order: each has a key that says where it goes among those of its parent.
// Layers, shared styles and variables are written one kind after another, and an internal page
// can have some of each.
test('no two records of a page have the same place on it', async () => {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const internal = graph.addPage('Internal')
  graph.updateNode(internal.id, { internalOnly: true })
  for (const parent of [page, internal])
    for (const name of ['One', 'Two', 'Three']) add(graph, 'FRAME', name, {}, parent)
  add(graph, 'TEXT', 'Body', { text: 'Ag', sharedStyleType: 'TEXT' }, internal)
  for (const group of ['Radius', 'Spacing']) {
    const { id } = graph.createCollection(group)
    for (const size of [8, 16]) graph.createVariable(`${group} ${size}`, 'FLOAT', id, size)
  }

  const records = await savedRecords(graph)
  const places = records.flatMap(({ parentIndex }) =>
    parentIndex ? { parent: guidToString(parentIndex.guid), position: parentIndex.position } : []
  )
  const distinct = new Set(places.map(({ parent, position }) => JSON.stringify([parent, position])))
  expect(distinct.size).toBe(places.length)

  // Three layers and a style, then the variables.
  const saved = records.find(({ name }) => name === 'Internal')
  const parent = saved?.guid && guidToString(saved.guid)
  expect(places.filter((place) => place.parent === parent).length).toBeGreaterThan(5)
})
