import { expect, test } from 'bun:test'

import { SceneGraph, setInstanceOverride, type SceneNode, type Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

const paint = (color: Color) =>
  ({ type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL' }) as const
const line = (color: Color): Stroke => ({
  ...paint(color),
  weight: 1,
  align: 'CENTER',
  cap: 'NONE',
  join: 'MITER',
  dashPattern: []
})
const RED = { r: 1, g: 0, b: 0, a: 1 }
const BLUE = { r: 0, g: 0, b: 1, a: 1 }

/**
 * A layer of a component as its copy has it after the component is synchronized, when the copy
 * was given `changes` of which only the `own` fields are its own.
 */
function afterSync(
  type: 'TEXT' | 'RECTANGLE',
  inComponent: Partial<SceneNode>,
  changes: Partial<SceneNode>,
  own: string[]
) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', pageId)
  graph.createNode(type, component.id, inComponent)
  const copy = graph.createInstance(component.id, pageId)
  if (!copy) throw new Error('No copy')
  const [layerId] = copy.childIds
  graph.updateNode(layerId, changes)
  for (const field of own)
    setInstanceOverride(copy.instanceOverrides, copy.id, layerId, field, true)
  graph.syncInstances(component.id)
  return graph.getNode(layerId)
}

test('text a copy wrote stays, and takes the color and the variables of its component', () => {
  expect(
    afterSync(
      'TEXT',
      { text: 'Name', fills: [paint(RED)], boundVariables: { 'fills/0/color': 'brand' } },
      {
        text: 'Ada',
        fills: [paint(BLUE)],
        boundVariables: { 'fills/0/color': 'other', width: 'column' }
      },
      ['text', 'boundVariables/width']
    )
  ).toMatchObject({
    text: 'Ada',
    fills: [paint(RED)],
    boundVariables: { 'fills/0/color': 'brand', width: 'column' }
  })
})

test('a stroke a copy drew stays on a layer its component hides', () => {
  expect(
    afterSync(
      'RECTANGLE',
      { visible: false, strokes: [line(RED)] },
      { visible: true, strokes: [line(BLUE)] },
      ['strokes']
    )
  ).toMatchObject({ visible: false, strokes: [line(BLUE)] })
})
