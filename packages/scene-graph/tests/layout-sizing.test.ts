import { describe, expect, test } from 'bun:test'

import {
  fillingParentUpdates,
  layoutSizing,
  layoutSizingUpdates,
  type SceneNode
} from '@kalka/scene-graph'

import { at, frame, stage } from './helpers/stage'

type Fields = Partial<SceneNode>

/** A small frame in a larger one, for the sizing functions that take a graph and a layer. */
function nested(outer: Fields, inner: Fields = {}) {
  const { graph, id, layer } = stage(
    frame(
      'Outer',
      { ...at(0, 0, 300, 200), ...outer },
      frame('Inner', { ...at(0, 0, 40, 30), ...inner })
    )
  )
  return { graph, inner: layer('Inner'), outerId: id('Outer') }
}

describe('a frame that is stretched across a row can be given a fixed height', () => {
  test('though the row stretches all it holds', () => {
    const { graph, inner } = nested({ layoutMode: 'HORIZONTAL', counterAxisAlign: 'STRETCH' })
    expect(layoutSizing(graph, inner, 'VERTICAL')).toBe('FILL')
    const updates = layoutSizingUpdates(graph, inner, 'VERTICAL', 'FIXED')
    expect(updates).toEqual({ layoutAlignSelf: 'MIN' })
    graph.updateNode(inner.id, updates)
    expect(layoutSizing(graph, inner, 'VERTICAL')).toBe('FIXED')
  })

  test('by no longer stretching itself', () => {
    const { graph, inner } = nested({ layoutMode: 'HORIZONTAL' }, { layoutAlignSelf: 'STRETCH' })
    const updates = layoutSizingUpdates(graph, inner, 'VERTICAL', 'FIXED')
    expect(updates).toEqual({ layoutAlignSelf: 'AUTO' })
  })
})

describe('to be filled, a frame', () => {
  test.each([
    ['HORIZONTAL', { counterAxisSizing: 'FIXED' }],
    ['VERTICAL', { primaryAxisSizing: 'FIXED' }]
  ] as const)('stops hugging what it holds, if only along the %s axis', (axis, updates) => {
    const { graph, inner, outerId } = nested({
      layoutMode: 'VERTICAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    expect(fillingParentUpdates(graph, inner, axis)).toEqual({ id: outerId, updates })
  })

  test.each<[string, Fields]>([
    ['is fixed already', { layoutMode: 'VERTICAL', counterAxisSizing: 'FIXED' }],
    ['has no auto layout', { layoutMode: 'NONE' }]
  ])('stays as it is if it %s', (_, outer) => {
    const { graph, inner } = nested(outer)
    expect(fillingParentUpdates(graph, inner, 'HORIZONTAL')).toBeUndefined()
  })
})
