import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { changedLayerFields } from '@kalka/scene-graph/diff'

/** The fields that differ once `edit` is written over a copy of one layer. */
function changedBy(start: Partial<SceneNode>, edit: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const layer = graph.createNode('FRAME', graph.rootId, start)
  const before = { ...structuredClone(layer), ...start }
  return changedLayerFields(before, { ...structuredClone(before), ...edit })
}

const paint = (r: number): Partial<SceneNode> => ({
  fills: [{ type: 'SOLID', color: { r, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
})

describe('changedLayerFields', () => {
  test('reads a colour rounded to eight bits as the same', () => {
    expect(changedBy(paint(0.3), paint(Math.round(0.3 * 255) / 255))).toEqual([])
    expect(changedBy(paint(0.3), paint(0.31))).toEqual(['fills'])
  })

  test('compares unbounded and missing numbers as values', () => {
    expect(changedBy({ maxWidth: Infinity }, { maxWidth: Infinity })).toEqual([])
    expect(changedBy({ maxWidth: Infinity }, { maxWidth: 100 })).toEqual(['maxWidth'])
    expect(changedBy({ maxWidth: null }, { maxWidth: 0 })).toEqual(['maxWidth'])
  })

  test('tells records apart by their keys, in either direction', () => {
    const one = { boundVariables: { width: '1:1' } }
    const two = { boundVariables: { width: '1:1', height: '1:2' } }
    expect(changedBy(one, two)).toEqual(['boundVariables'])
    expect(changedBy(two, one)).toEqual(['boundVariables'])
    expect(changedBy(one, { boundVariables: { height: '1:1' } })).toEqual(['boundVariables'])
  })

  test('ignores where the layer is and what its file recorded', () => {
    expect(changedBy({}, { id: '9:9', parentId: '9:8', childIds: ['9:7'] })).toEqual([])
  })
})
