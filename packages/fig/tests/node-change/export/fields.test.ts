import { beforeAll, describe, expect, test } from 'bun:test'

import { recordFor, recordsOf, solidPaint, BLUE } from '#fig-tests/helpers/records'

import { getCompiledSchema, initCodec, type NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'
import { createDefaultSourceMetadata } from '@kalka/scene-graph/node-defaults'

beforeAll(() => initCodec())

describe('a layer is written with', () => {
  test.each<[string, SceneNode['type'], Partial<SceneNode>, NodeChange]>([
    [
      'its mask',
      'RECTANGLE',
      { isMask: true, maskType: 'LUMINANCE', maskIsOutline: true },
      { mask: true, maskType: 'LUMINANCE', maskIsOutline: true }
    ],
    [
      'smooth corners',
      'RECTANGLE',
      { cornerRadius: 24, cornerSmoothing: 0.72 },
      { cornerSmoothing: 0.72 }
    ],
    ['the limit of its sharp joins', 'VECTOR', { strokeMiterLimit: 12 }, { miterLimit: 12 }],
    ['the clip of a frame', 'FRAME', { clipsContent: true }, { frameMaskDisabled: false }],
    [
      'a frame that lets content out',
      'FRAME',
      { clipsContent: false },
      { frameMaskDisabled: true }
    ],
    ['a frame as it is made', 'FRAME', {}, { frameMaskDisabled: true }],
    [
      'the styles it uses',
      'FRAME',
      {
        fillStyleId: '7:1',
        strokeStyleId: '7:2',
        textStyleId: '7:3',
        effectStyleId: '7:4',
        gridStyleId: '7:5'
      },
      {
        styleIdForFill: { guid: { sessionID: 7, localID: 1 } },
        styleIdForStrokeFill: { guid: { sessionID: 7, localID: 2 } },
        styleIdForText: { guid: { sessionID: 7, localID: 3 } },
        styleIdForEffect: { guid: { sessionID: 7, localID: 4 } },
        styleIdForGrid: { guid: { sessionID: 7, localID: 5 } }
      }
    ],
    [
      'its columns',
      'FRAME',
      { layoutGrids: [{ pattern: 'COLUMNS', count: 6, gutterSize: 20, visible: true }] },
      {
        layoutGrids: [
          {
            pattern: 'STRIPES',
            axis: 'X',
            type: 'STRETCH',
            numSections: 6,
            gutterSize: 20,
            visible: true
          }
        ]
      } as NodeChange
    ]
  ])('%s', (_what, type, fields, record) => {
    expect(recordFor(type, fields)).toMatchObject(record)
  })

  test.each([
    ['UNION', 'UNION'],
    ['SUBTRACT', 'SUBTRACT'],
    ['INTERSECT', 'INTERSECT'],
    ['EXCLUDE', 'XOR']
  ] as const)('the operation %s, which Figma names %s', (booleanOperation, written) => {
    const record = recordFor('BOOLEAN_OPERATION', { booleanOperation })

    expect(record).toMatchObject({ type: 'BOOLEAN_OPERATION', booleanOperation: written })
    expect(() => getCompiledSchema().encodeNodeChange(record)).not.toThrow()
  })
})

test('the shapes of a boolean operation follow it, in their order', () => {
  const graph = new SceneGraph()
  const { id } = graph.createNode('BOOLEAN_OPERATION', graph.getPages()[0].id)
  graph.createNode('RECTANGLE', id)
  graph.createNode('ELLIPSE', id)

  expect(
    recordsOf(graph, id).map(({ type, parentIndex }) => [type, parentIndex?.position])
  ).toEqual([
    ['BOOLEAN_OPERATION', '!'],
    ['RECTANGLE', '!'],
    ['ELLIPSE', '"']
  ])
})

// Figma bevels the corners of a layer whose record has no join.
test.each(['VECTOR', 'FRAME', 'TEXT', 'INSTANCE'] as const)(
  'a new %s says that its corners are pointed',
  (type) => {
    expect(recordFor(type, {}).strokeJoin).toBe('MITER')
  }
)

// What Figma's file said is kept for fields Kalka does not know, and must not win over an edit.
test.each<[Partial<SceneNode>, NodeChange, NodeChange]>([
  [{ cornerSmoothing: 0 }, { cornerSmoothing: 0.72 }, { cornerSmoothing: 0 }],
  [{ strokeMiterLimit: 4 }, { miterLimit: 9 }, { miterLimit: 4 }],
  [{ strokeJoin: 'MITER' }, { strokeJoin: 'BEVEL' }, { strokeJoin: 'MITER' }]
])('%j, back to the default after %j, is written', (fields, opened, record) => {
  expect(recordFor('VECTOR', fields, opened)).toMatchObject(record)
})

describe('paints of Figma that Kalka does not draw', () => {
  test.each<[Omit<Fill, 'color' | 'opacity' | 'visible'>, object]>([
    [
      {
        type: 'PATTERN',
        sourceNodeId: '12:34',
        scale: 1.5,
        spacing: 6,
        patternSpacing: { x: 8, y: 12 },
        patternTileType: 'VERTICAL_HEXAGONAL',
        verticalAlignment: 'CENTER',
        horizontalAlignment: 'END'
      },
      { sourceNodeId: { sessionID: 12, localID: 34 } }
    ],
    [{ type: 'NOISE', noiseType: 'MONOTONE', density: 0.25, noiseSize: { x: 14, y: 18 } }, {}],
    [
      { type: 'CUSTOM', customEffectId: '56:78' },
      { customEffectId: { guid: { sessionID: 56, localID: 78 } } }
    ]
  ])('%j keeps its settings', (settings, renamed) => {
    const { blendMode: _blendMode, ...shared } = solidPaint(BLUE)

    expect(
      recordFor('RECTANGLE', { fills: [{ ...shared, ...settings }] }).fillPaints
    ).toMatchObject([{ ...settings, ...renamed }])
  })
})

test('the definition of a style is written under its own number, with its kind', () => {
  const style = { name: 'Brand/Main', sharedStyleType: 'FILL', internalOnly: true } as const

  expect(recordFor('RECTANGLE', style, {})).toMatchObject({
    guid: { sessionID: 1, localID: 2 },
    name: 'Brand/Main',
    styleType: 'FILL'
  })
})

test('a layer names the library style it follows only when the library gave the style a key', () => {
  const names = (rawNodeFields: Record<string, unknown>) => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const source = createDefaultSourceMetadata()
    graph.createNode('RECTANGLE', page, {
      sharedStyleType: 'FILL',
      source: { ...source, id: '5:6', fig: { ...source.fig, rawNodeFields } }
    })
    const layer = graph.createNode('RECTANGLE', page, { fillStyleId: '5:6' })
    return recordsOf(graph, layer.id)[0].styleIdForFill
  }
  expect(names({ key: 'abc', version: '1:2' })).toEqual({
    assetRef: { key: 'abc', version: '1:2' }
  })
  expect(names({ version: '1:2' })).toEqual({ guid: { sessionID: 5, localID: 6 } })
})
