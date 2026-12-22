import { expect, test } from 'bun:test'

import { layerStyle } from '#dom-css/export/layer-style'

import { SceneGraph } from '@kalka/scene-graph'

test('a side wider than the border its author wrote for all sides stays wider', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const color = { r: 1, g: 0, b: 0, a: 1 }
  const layer = graph.createNode('FRAME', page.id, {
    strokes: [{ type: 'SOLID', color, weight: 3, opacity: 1, visible: true, align: 'INSIDE' }],
    strokesIncludedInLayout: true,
    independentStrokeWeights: true,
    borderTopWeight: 3,
    borderRightWeight: 3,
    borderBottomWeight: 3,
    borderLeftWeight: 9,
    style: { border: '3px solid var(--line)' }
  })
  const properties = Object.entries(
    layerStyle(layer, { parent: page, css: (_field, value) => value })
  )
  const at = (name: string) => properties.findIndex(([property]) => property === name)
  expect(at('border')).toBeGreaterThanOrEqual(0)
  expect(at('border-left-width')).toBeGreaterThan(at('border'))
  expect(properties[at('border-left-width')][1]).toBe('9px')
})
