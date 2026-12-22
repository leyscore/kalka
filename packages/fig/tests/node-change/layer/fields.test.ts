import { describe, expect, test } from 'bun:test'

import { BLUE, RED, solidPaint } from '#fig-tests/helpers/records'
import { nodeChangeToProps } from '#fig/node-change/convert'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'

type Case = [what: string, record: NodeChange, layer: Partial<SceneNode> & { nodeType?: string }]

const SHADOW = {
  color: { ...RED, a: 0.25 },
  offset: { x: 4, y: 5 },
  radius: 8,
  spread: 1,
  visible: true
}

function expectLayer(record: NodeChange, layer: object) {
  expect(nodeChangeToProps(record, [])).toMatchObject(layer)
}

describe('what a record is', () => {
  test.each<Case>([
    ['a frame', { type: 'FRAME' }, { nodeType: 'FRAME' }],
    [
      'a frame that fits its content',
      { type: 'FRAME', resizeToFit: true },
      { nodeType: 'GROUP', clipsContent: false }
    ],
    ['a frame said not to', { type: 'FRAME', resizeToFit: false }, { nodeType: 'FRAME' }],
    [
      'an auto layout that hugs',
      { type: 'FRAME', stackMode: 'VERTICAL', stackPrimarySizing: 'RESIZE_TO_FIT' },
      { nodeType: 'FRAME' }
    ],
    [
      'an auto layout that also fits its content',
      { type: 'FRAME', stackMode: 'HORIZONTAL', resizeToFit: true },
      { nodeType: 'FRAME' }
    ],
    [
      'a boolean operation',
      { type: 'BOOLEAN_OPERATION', booleanOperation: 'SUBTRACT' },
      { nodeType: 'BOOLEAN_OPERATION', booleanOperation: 'SUBTRACT' }
    ],
    [
      'XOR, which Kalka calls exclude',
      { type: 'BOOLEAN_OPERATION', booleanOperation: 'XOR' },
      { booleanOperation: 'EXCLUDE' }
    ],
    [
      'an operation left out, which is a union',
      { type: 'BOOLEAN_OPERATION' },
      { booleanOperation: 'UNION' }
    ]
  ])('%s', (_, record, layer) => expectLayer(record, layer))
})

describe('how it looks', () => {
  test.each<Case>([
    [
      'constraints',
      { horizontalConstraint: 'STRETCH', verticalConstraint: 'CENTER' },
      { horizontalConstraint: 'STRETCH', verticalConstraint: 'CENTER' }
    ],
    ['constraints left out', {}, { horizontalConstraint: 'MIN', verticalConstraint: 'MIN' }],
    [
      'smooth corners',
      { cornerRadius: 24, cornerSmoothing: 0.7 },
      { cornerRadius: 24, cornerSmoothing: 0.7 }
    ],
    [
      'shadows',
      {
        effects: [
          { type: 'DROP_SHADOW', ...SHADOW },
          { type: 'INNER_SHADOW', ...SHADOW }
        ]
      },
      {
        effects: [
          { type: 'DROP_SHADOW', ...SHADOW },
          { type: 'INNER_SHADOW', ...SHADOW }
        ]
      }
    ],
    [
      'an outlined luminance mask',
      { mask: true, maskType: 'LUMINANCE', maskIsOutline: true },
      { isMask: true, maskType: 'LUMINANCE', maskIsOutline: true }
    ],
    [
      'how a stroke ends, turns and breaks',
      {
        type: 'VECTOR',
        strokePaints: [solidPaint(BLUE)],
        strokeWeight: 3,
        strokeCap: 'ROUND',
        strokeJoin: 'BEVEL',
        miterLimit: 9,
        dashPattern: [10, 5]
      },
      {
        strokes: [
          {
            ...solidPaint(BLUE),
            weight: 3,
            align: 'CENTER',
            cap: 'ROUND',
            join: 'BEVEL',
            dashPattern: [10, 5]
          }
        ],
        strokeMiterLimit: 9
      }
    ]
  ])('%s', (_, record, layer) => expectLayer({ type: 'RECTANGLE', ...record }, layer))
})

describe('fills', () => {
  const read = (paint: object) =>
    nodeChangeToProps(
      { type: 'RECTANGLE', fillPaints: [{ color: RED, ...paint }] } as NodeChange,
      []
    ).fills

  test.each(['GRADIENT_LINEAR', 'GRADIENT_RADIAL'] as const)(
    '%s keeps its stops and its transform',
    (type) => {
      const stops = [
        { color: RED, position: 0 },
        { color: BLUE, position: 1 }
      ]
      const transform = { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.75 }

      expect(read({ type, stops, transform, opacity: 0.8 })).toMatchObject([
        { type, opacity: 0.8, gradientStops: stops, gradientTransform: transform }
      ])
    }
  )

  test('a pattern keeps its tiles and names its source', () => {
    const tiles = {
      scale: 1.5,
      spacing: 6,
      patternSpacing: { x: 8, y: 12 },
      patternTileType: 'HORIZONTAL_HEXAGONAL',
      verticalAlignment: 'CENTER',
      horizontalAlignment: 'END',
      opacity: 0.75
    }

    expect(
      read({ type: 'PATTERN', sourceNodeId: { sessionID: 12, localID: 34 }, ...tiles })
    ).toMatchObject([{ type: 'PATTERN', sourceNodeId: '12:34', ...tiles }])
  })

  test('noise and custom fills keep the settings Kalka cannot draw', () => {
    const noise = {
      type: 'NOISE',
      noiseType: 'DUOTONE',
      density: 0.42,
      noiseSize: { x: 16, y: 17 }
    }
    const customEffectId = { guid: { sessionID: 56, localID: 78 } }

    expect(read(noise)).toMatchObject([noise])
    expect(read({ type: 'CUSTOM', customEffectId })).toMatchObject([
      { type: 'CUSTOM', customEffectId: '56:78' }
    ])
  })
})
