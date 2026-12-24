import { expect, test } from 'bun:test'

import { findLayerByPath, layerPath } from '@kalka/scene-graph'

import { frame, stage } from '../helpers/stage'

test('a layer is found again by its path, whatever the names on the way', () => {
  const tricky = ['Wifi#1', '50%', 'Label', 'Label'].map((name) => frame(name))
  const { graph, id } = stage(frame('Card', {}, frame('Row/1', {}, ...tricky)))
  const [card, row] = ['Card', 'Row/1'].map(id)
  expect(layerPath(graph, card, row)).toBe('Row%2F1')

  const layers = graph.getChildren(row).map((layer) => layer.id)
  const found = layers.map((layer) => findLayerByPath(graph, card, layerPath(graph, card, layer)))
  expect(found.map((layer) => layer?.id)).toEqual(layers)
})

test('a path ends if a broken file has two layers in each other', () => {
  const { graph, id } = stage(frame('Card'), frame('A', {}, frame('B')))
  const [card, a, b] = ['Card', 'A', 'B'].map(id)
  graph.setNodeFieldsRaw(a, { parentId: b })
  expect(layerPath(graph, card, b)).toBeString()
})
