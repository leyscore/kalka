import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { attributesOf } from './helpers/jsx'

test('attributes set what they say, the rest is as in a new layer, and no layer is made', () => {
  const graph = new SceneGraph()
  const before = graph.nodeCount
  const wide = attributesOf('FRAME', 'w={320} opacity={0.4}', graph).fields
  const round = attributesOf('FRAME', 'w={320} rounded={6}', graph).fields

  expect(wide).toMatchObject({ width: 320, opacity: 0.4, cornerRadius: 0, visible: true })
  expect(round).toMatchObject({ width: 320, opacity: 1, cornerRadius: 6, visible: true })
  expect(graph.nodeCount).toBe(before)
})

test('the words of a text can be an attribute', () => {
  expect(attributesOf('TEXT', 'text="Good evening"').fields.text).toBe('Good evening')
})

test('an attribute can follow a variable, by its name', () => {
  const graph = new SceneGraph()
  const { id } = graph.createCollection('Colors')
  const ink = graph.createVariable('Ink', 'COLOR', id, { r: 0, g: 0, b: 0, a: 1 })
  const { bindings } = attributesOf('FRAME', 'bg={designVar("Ink")}', graph)
  expect(bindings).toEqual({ 'fills/0/color': ink.id })
})
