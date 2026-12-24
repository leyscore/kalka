import { expect, test } from 'bun:test'

import { applyDocumentPaintBindings } from '#fig/document/bindings/paint'

import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

// A paint is drawn at its opacity and not at the alpha of its colour, so the alpha of a variable
// goes there, in place of whatever the paint had from before it was bound.
test.each([
  ['fills', { was: 1, alpha: 0.2 }],
  ['fills', { was: 0.5, alpha: 1 }],
  ['strokes', { was: 1, alpha: 0.4 }]
] as const)('%s painted with a variable are as opaque as it is: %o', (field, { was, alpha }) => {
  const graph = new SceneGraph()
  const colors = graph.createCollection('Colors')
  const accent = { r: 1, g: 0, b: 1 }
  const variable = graph.createVariable('Accent', 'COLOR', colors.id, { ...accent, a: alpha })
  const paint: Fill = {
    type: 'SOLID',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: was,
    visible: true
  }
  const paints: Partial<SceneNode> =
    field === 'fills'
      ? { fills: [paint] }
      : { strokes: [{ ...paint, type: 'SOLID', weight: 1, align: 'INSIDE' }] }
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    ...paints,
    boundVariables: { [`${field}/0/color`]: variable.id }
  })

  applyDocumentPaintBindings(graph, [node])
  const [painted] = node[field]
  expect(painted.color).toEqual({ ...accent, a: 1 })
  expect(painted.opacity).toBeCloseTo(alpha)
})
