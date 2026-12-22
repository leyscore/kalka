import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode, type Stroke } from '@kalka/scene-graph'
import { borderInset } from '@kalka/scene-graph/css-model'

const stroke: Stroke = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  weight: 3,
  align: 'INSIDE'
}
const thickLeft: Partial<SceneNode> = {
  strokes: [stroke],
  strokesIncludedInLayout: true,
  independentStrokeWeights: true,
  borderTopWeight: 3,
  borderLeftWeight: 9
}

test.each<[string, Partial<SceneNode>, number, number]>([
  ['a stroke in the layout', { strokes: [stroke], strokesIncludedInLayout: true }, 3, 3],
  ['a stroke drawn as an outline', { strokes: [stroke] }, 0, 0],
  ['a thicker side', thickLeft, 9, 3],
  // Its sides are written after a shorthand, so they win over it.
  ['a thicker side over its own CSS', { ...thickLeft, style: { border: '3px solid red' } }, 9, 3],
  ['a side its own CSS gives', { ...thickLeft, style: { 'border-left-width': '1px' } }, 1, 3],
  ['its own CSS alone', { style: { border: '2px dashed currentcolor' } }, 2, 2]
])('what a frame holds starts inside its border: %s', (_name, fields, left, top) => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, fields)
  expect([borderInset(frame, 'left'), borderInset(frame, 'top')]).toEqual([left, top])
})
