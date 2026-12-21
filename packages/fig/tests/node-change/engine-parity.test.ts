import { describe, expect, test } from 'bun:test'

import { encodePathCommandsBlob } from '#fig/node-change/path/commands'
import { encodeVectorNetworkBlob } from '#fig/node-change/vector/network'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { engineMismatches } from '../helpers/engine-parity'
import { figArchiveOf, readFixtureBytes } from '../helpers/fig-fixtures'

const guid = (localID: number) => ({ sessionID: 1, localID })
const kalka = (key: string, value: string) => ({ pluginID: 'kalka', key, value })

/** Records that reach the branches the fixtures may not: one of each kind of edge case. */
const RECORDS: NodeChange[] = [
  { guid: guid(1), type: 'DOCUMENT', name: 'Document' },
  {
    guid: guid(2),
    type: 'CANVAS',
    name: 'Page',
    guides: [
      { axis: 'X', offset: 10, guid: guid(90) },
      { axis: 'Y', offset: 20 },
      { axis: 'X', offset: Number.NaN }
    ]
  },
  {
    guid: guid(3),
    type: 'FRAME',
    stackMode: 'GRID',
    gridColumnGap: -4,
    gridRowGap: 8,
    gridColumns: {
      entries: [
        { id: guid(11), position: '!' },
        { id: guid(10), position: ' ' }
      ]
    },
    gridColumnsSizing: {
      entries: [
        { id: guid(10), trackSize: { maxSizing: { type: 'FIXED', value: 40 } } },
        { id: guid(11), trackSize: { minSizing: { type: 'HUG' } } }
      ]
    },
    gridRows: { entries: [{ id: guid(20), position: ' ' }] },
    gridChildHorizontalAlign: 'CENTER',
    fillPaints: [{ type: 'SOLID', visible: true }]
  },
  {
    guid: guid(4),
    type: 'FRAME',
    resizeToFit: true,
    transform: { m00: -0.5, m01: 0.866, m02: 30, m10: 0.866, m11: 0.5, m12: 40 },
    size: { x: 80, y: 20 }
  },
  {
    guid: guid(5),
    type: 'FRAME',
    stackMode: 'HORIZONTAL',
    stackCounterSpacing: Number.NaN,
    stackSpacing: 6,
    stackPadding: 3,
    stackPaddingRight: 9,
    stackCounterSizing: 'RESIZE_TO_FIT',
    strokePaints: [{ type: 'SOLID', visible: true }],
    frameMaskDisabled: false,
    minSize: { value: { x: 10, y: 0 } },
    maxSize: { value: { x: Number.POSITIVE_INFINITY, y: 300 } },
    pluginData: [kalka('layoutDirection', 'RTL')]
  },
  { guid: guid(6), type: 'BOOLEAN_OPERATION', booleanOperation: 'XOR', mask: true },
  {
    guid: guid(7),
    type: 'FRAME',
    componentPropDefs: [{ type: 'VARIANT' }],
    cornerRadius: 4,
    rectangleTopLeftCornerRadius: 12,
    strokeWeight: Number.NaN,
    opacity: Number.POSITIVE_INFINITY
  },
  {
    guid: guid(8),
    type: 'FRAME',
    pluginData: [kalka('nodeType', 'COMPONENT_SET'), kalka('layoutDirection', 'SIDEWAYS')],
    maskType: 'OUTLINE',
    styleType: 'FILL',
    horizontalConstraint: 'SCALE'
  },
  {
    guid: guid(9),
    type: 'REGULAR_POLYGON',
    layoutGrids: [{ type: 'STRETCH', axis: 'X', numSections: 3, gutterSize: 20 }]
  },
  {
    guid: guid(12),
    type: 'RECTANGLE',
    fillPaints: [
      {
        type: 'GRADIENT_LINEAR',
        opacity: 0.5,
        stops: [
          { color: { r: 1, g: 0, b: 0, a: 1 }, position: 0 },
          { color: { r: 0, g: 0, b: 1, a: 0.5 }, position: 1 }
        ],
        transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      },
      {
        type: 'IMAGE',
        image: { hash: new Uint8Array([0, 15, 255, 16]) },
        imageScaleMode: 'STRETCH',
        transform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0 },
        paintFilter: { exposure: 0.3, contrast: -0.2, vibrance: Number.NaN, shadows: 0 },
        blendMode: 'MULTIPLY',
        visible: false
      },
      {
        type: 'IMAGE',
        image: { hash: new Uint8Array() },
        filterColorAdjust: {
          tint: 0.1,
          shadows: 0,
          highlights: 0,
          detail: 0,
          exposure: 0,
          vignette: 0,
          temperature: 0,
          vibrance: 0
        }
      },
      { type: 'IMAGE', paintFilter: { exposure: Number.POSITIVE_INFINITY } },
      {
        type: 'VIDEO',
        image: { hash: new Uint8Array([1, 2]) },
        video: { hash: new Uint8Array([3, 4]) },
        imageScaleMode: 'TILE',
        scale: 2
      },
      {
        type: 'PATTERN',
        sourceNodeId: guid(40),
        spacing: 0,
        patternSpacing: { x: 4, y: 8 },
        patternTileType: 'HORIZONTAL_HEXAGONAL',
        verticalAlignment: 'CENTER',
        horizontalAlignment: 'END'
      },
      {
        type: 'NOISE',
        noiseType: 'DUOTONE',
        density: Number.NaN,
        noiseSize: { x: 2, y: 2 },
        customEffectId: { guid: guid(41) }
      }
    ],
    strokePaints: [{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 } }],
    strokeWeight: 3,
    strokeAlign: 'INSIDE',
    strokeCap: 'ROUND',
    strokeJoin: 'BEVEL',
    dashPattern: [4, 2],
    effects: [
      {
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0, a: 0.25 },
        offset: { x: 0, y: 4 },
        radius: 8
      },
      { type: 'REPEAT', count: 3 },
      {
        type: 'FOREGROUND_BLUR',
        radius: 4,
        blurOpType: 'PROGRESSIVE',
        startOffset: { x: 0.5, y: 0 },
        endOffset: { x: 0.5, y: 1 }
      },
      { type: 'BACKGROUND_BLUR', blurOpType: 'NORMAL', visible: false },
      {
        type: 'NOISE',
        noiseType: 'MULTITONE',
        noiseSize: { x: 3, y: 3 },
        density: 0.4,
        secondaryColor: { r: 1, g: 1, b: 1, a: 1 },
        opacity: 0.6
      },
      { type: 'GRAIN', clipToShape: false },
      { type: 'GLASS', refractionIntensity: 0.5, specularAngle: 45, bevelSize: 2 }
    ],
    styleIdForFill: { guid: guid(30) },
    styleIdForStrokeFill: { guid: { sessionID: 0xffffffff, localID: 0xffffffff } },
    styleIdForEffect: { assetRef: { key: 'abc', version: '1' } },
    videoPlayback: { autoplay: true, mediaLoop: true, startTimeMs: 1500, endTimeMs: 1000 }
  },
  {
    guid: guid(13),
    type: 'ELLIPSE',
    strokePaints: [{ type: 'SOLID' }],
    strokeAlign: 'OUTSIDE',
    styleType: 'EFFECT',
    videoPlayback: { muted: true, showControls: true, endTimeMs: 2500 }
  }
] as NodeChange[]

const triangle = encodeVectorNetworkBlob(
  {
    vertices: [
      { x: 0, y: 0, handleMirroring: 'ANGLE_AND_LENGTH', strokeJoin: 'ROUND', cornerRadius: 4 },
      { x: 10, y: 0.1, strokeCap: 'ARROW_LINES' },
      { x: 5, y: 20 }
    ],
    segments: [
      { start: 0, end: 1, tangentStart: { x: 1, y: 0.3 }, tangentEnd: { x: 0, y: -2 } },
      { start: 1, end: 2, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } },
      { start: 2, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }
    ],
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
  },
  new Map([
    ['ANGLE_AND_LENGTH|ROUND|4', 1],
    ['NONE|ARROW_LINES||', 3]
  ]),
  [2]
)
const twoRegions = encodeVectorNetworkBlob({
  vertices: [{ x: 0, y: 0 }],
  segments: [{ start: 0, end: 0, tangentStart: { x: 0, y: 0 }, tangentEnd: { x: 0, y: 0 } }],
  regions: [
    { windingRule: 'EVENODD', loops: [[0], []] },
    { windingRule: 'NONZERO', loops: [] }
  ]
})
const outline = encodePathCommandsBlob([
  { type: 'M', x: 0, y: 0 },
  { type: 'L', x: 10, y: 0 },
  { type: 'Z' }
])
const BLOBS = [triangle, outline, new Uint8Array(), triangle.subarray(0, 30), twoRegions]
const brush = {
  type: 'SCATTER',
  id: 'brush-1',
  gap: 2,
  wiggle: 0.5,
  sizeJitter: 0,
  angularJitter: 1e-7,
  rotation: -3,
  reverse: true,
  seed: 42,
  extra: 'dropped'
}

/** Vector networks, outlines and stroke shapes, read from the message's blobs. */
const VECTOR_RECORDS: NodeChange[] = [
  {
    guid: guid(30),
    type: 'VECTOR',
    size: { x: 20, y: 20 },
    vectorData: {
      vectorNetworkBlob: 0,
      normalizedSize: { x: 10, y: 20 },
      styleOverrideTable: [
        { styleID: 1, handleMirroring: 'ANGLE_AND_LENGTH', strokeJoin: 'ROUND', cornerRadius: 4 },
        { styleID: 2, fillPaints: [{ type: 'SOLID', visible: true }] },
        { styleID: 3, strokeCap: 'ARROW_LINES' },
        { styleID: 3, strokeCap: 'ROUND', strokeJoin: 'BEVEL' }
      ]
    },
    fillGeometry: [{ windingRule: 'ODD', commandsBlob: 1, styleID: 2 }],
    strokeGeometry: [
      { windingRule: 'NONZERO', commandsBlob: 1 },
      { commandsBlob: 2 },
      { commandsBlob: 99 }
    ],
    dashPattern: [4, 2],
    miterLimit: 10,
    borderTopWeight: 2,
    borderLeftWeight: Number.NaN,
    borderStrokeWeightsIndependent: true,
    variableWidthPoints: [
      { position: 0.5, ascent: 1 },
      { position: Number.NaN },
      { descent: 0.25 }
    ],
    pluginData: [kalka('strokeBrush', JSON.stringify(brush))]
  },
  {
    guid: guid(31),
    type: 'ELLIPSE',
    arcData: { startingAngle: 1, innerRadius: Number.NaN },
    strokeJoin: 'BEVEL',
    strokeCap: 'SQUARE',
    vectorData: { vectorNetworkBlob: 3, normalizedSize: { x: 1, y: 1 } },
    pluginData: [kalka('strokeBrush', JSON.stringify({ ...brush, gap: '2' }))]
  },
  {
    guid: guid(32),
    type: 'VECTOR',
    vectorData: { vectorNetworkBlob: 4, normalizedSize: { x: 0, y: 5 } },
    fillGeometry: [
      { windingRule: 'NONZERO', commandsBlob: 1 },
      { windingRule: 'ODD', commandsBlob: 1 }
    ],
    pluginData: [kalka('strokeBrush', '{not json')]
  },
  {
    guid: guid(33),
    type: 'VECTOR',
    size: { x: 8, y: 0 },
    vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 4, y: 4 } },
    fillGeometry: [{ windingRule: 'ODD', commandsBlob: 1 }]
  },
  { guid: guid(34), type: 'VECTOR', vectorData: { vectorNetworkBlob: 7 } }
] as NodeChange[]

describe('the engine converts records as the JavaScript conversion does', () => {
  test('edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(RECORDS))
    expect(engineMismatches(file)).toEqual([])
  })

  test('vector networks, outlines and strokes', async () => {
    const file = new Uint8Array(await figArchiveOf(VECTOR_RECORDS, BLOBS))
    expect(engineMismatches(file)).toEqual([])
  })

  for (const name of [
    'circle-text.fig',
    'gold-preview.fig',
    'slots.fig',
    'variable-override-precedence.fig'
  ]) {
    test(name, () => {
      expect(engineMismatches(readFixtureBytes(name))).toEqual([])
    })
  }
})
