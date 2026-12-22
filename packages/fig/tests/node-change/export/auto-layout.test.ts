import { describe, expect, test } from 'bun:test'

import { recordFor, recordsOf } from '#fig-tests/helpers/records'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** The records of a frame and of one layer in it. */
function inFrame(frame: Partial<SceneNode>, child: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const { id } = graph.createNode('FRAME', graph.getPages()[0].id, frame)
  graph.createNode('RECTANGLE', id, { width: 40, height: 40, ...child })
  return recordsOf(graph, id)
}

describe('a layer is written where it is', () => {
  test.each<[string, Partial<SceneNode>, Partial<SceneNode>]>([
    [
      'in a column',
      { layoutMode: 'VERTICAL', itemSpacing: 8, paddingLeft: 16, paddingTop: 16 },
      {}
    ],
    ['in a row', { layoutMode: 'HORIZONTAL', itemSpacing: 12 }, {}],
    ['placed freely in a column', { layoutMode: 'VERTICAL' }, { layoutPositioning: 'ABSOLUTE' }],
    ['in a plain frame', {}, {}]
  ])('%s', (_where, frame, child) => {
    const [, record] = inFrame(frame, { x: 75, y: 120, ...child })

    expect(record.transform).toMatchObject({ m02: 75, m12: 120 })
    expect(record.stackPositioning).toBe(child.layoutPositioning)
  })
})

// Figma has no stretch for a whole frame, only for each of its layers.
describe('a frame that stretches its layers', () => {
  const stretching = { layoutMode: 'VERTICAL', counterAxisAlign: 'STRETCH' } as const

  test.each<[string, Partial<SceneNode>, 'STRETCH' | 'CENTER' | undefined]>([
    ['a layer that says nothing stretches', {}, 'STRETCH'],
    ['a layer keeps its own alignment', { layoutAlignSelf: 'CENTER' }, 'CENTER'],
    ['a layer placed freely is left alone', { layoutPositioning: 'ABSOLUTE' }, undefined]
  ])('%s', (_what, child, alignment) => {
    const [frame, record] = inFrame(stretching, child)

    expect(frame.stackCounterAlignItems).toBe('MIN')
    expect(record.stackChildAlignSelf).toBe(alignment)
  })

  test('is aligned to the start when it is empty', () => {
    expect(recordFor('FRAME', stretching).stackCounterAlignItems).toBe('MIN')
  })
})

test.each([
  ['take space in auto layout when asked', 'VERTICAL', true, true],
  ['take none otherwise', 'VERTICAL', false, false],
  // What is placed freely in the frame starts inside them.
  ['take space outside auto layout too', 'NONE', true, true],
  ['say nothing of it outside auto layout otherwise', 'NONE', false, undefined]
] as const)('borders %s', (_what, layoutMode, strokesIncludedInLayout, written) => {
  expect(recordFor('FRAME', { layoutMode, strokesIncludedInLayout }).bordersTakeSpace).toBe(written)
})

test('a copy says of its layout only what it said in Figma', () => {
  const graph = new SceneGraph()
  const fromFigma = (
    type: SceneNode['type'],
    parentId: string,
    fields: Partial<SceneNode>,
    layout: SceneNode['source']['fig']['layout']
  ) => {
    const { id, source } = graph.createNode(type, parentId, fields)
    graph.setNodeFieldsRaw(id, { source: { ...source, fig: { ...source.fig, layout } } })
    return id
  }
  const implicit = 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
  const list = fromFigma(
    'FRAME',
    graph.getPages()[0].id,
    { layoutMode: 'HORIZONTAL', counterAxisSizing: 'HUG' },
    { stackMode: 'HORIZONTAL', stackPrimarySizing: 'FIXED', stackCounterSizing: implicit }
  )
  fromFigma(
    'INSTANCE',
    list,
    { layoutMode: 'VERTICAL', layoutGrow: 1 },
    { stackMode: 'VERTICAL', stackChildPrimaryGrow: 1 }
  )
  const [frame, copy] = recordsOf(graph, list)

  expect(frame.stackCounterSizing).toBe(implicit)
  expect(copy).toMatchObject({ stackMode: 'VERTICAL', stackChildPrimaryGrow: 1 })
  const unsaid = [
    'stackPrimarySizing',
    'stackCounterSizing',
    'stackPrimaryAlignItems',
    'stackCounterAlignItems'
  ] as const
  expect(unsaid.filter((field) => copy[field] !== undefined)).toEqual([])
})
