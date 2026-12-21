import { describe, expect, test } from 'bun:test'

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
  }
] as NodeChange[]

/** A path's commands as Figma saves them: a command byte, then its points as float pairs. */
function pathBlob(commands: Array<[number, ...number[]]>): Uint8Array {
  const size = commands.reduce((total, [, ...points]) => total + 1 + points.length * 4, 0)
  const view = new DataView(new ArrayBuffer(size))
  let offset = 0
  for (const [command, ...points] of commands) {
    view.setUint8(offset++, command)
    for (const value of points) {
      view.setFloat32(offset, value, true)
      offset += 4
    }
  }
  return new Uint8Array(view.buffer)
}

const BLOBS = [
  // A line reaching past a 100 × 50 box on every side but the top right.
  pathBlob([[1, -10, -5], [2, 200, 120], [0]]),
  // A vector network with no vertex, segment or region.
  new Uint8Array(12),
  // A whitespace glyph: a lone close.
  new Uint8Array([0]),
  // A network cut short.
  new Uint8Array(4)
]

const textPath = (localID: number, vectorNetworkBlob: number, extra: Partial<NodeChange> = {}) =>
  ({
    guid: guid(localID),
    type: 'TEXT_PATH',
    size: { x: 100, y: 50 },
    transform: { m00: 1, m01: 0, m02: 10, m10: 0, m11: 1, m12: 20 },
    vectorData: { vectorNetworkBlob, normalizedSize: { x: 100, y: 50 } },
    ...extra
  }) as NodeChange

/** Text records that reach each branch of the text, font and glyph conversion. */
const TEXT_RECORDS: NodeChange[] = [
  {
    guid: guid(30),
    type: 'TEXT',
    fontName: { family: 'Roboto', style: 'SemiBold Italic', postscript: '' },
    fontSize: 20,
    lineHeight: { value: 150, units: 'PERCENT' },
    letterSpacing: { value: -2, units: 'PERCENT' },
    textDecoration: 'UNDERLINE',
    textDecorationThickness: { value: Number.NaN, units: 'PIXELS' },
    textUnderlineOffset: { value: 2, units: 'PIXELS' },
    fontVariantCaps: 'ALL_SMALL',
    fontVariantCommonLigatures: false,
    toggledOnOTFeatures: ['PCAP', 'CASE'],
    toggledOffOTFeatures: ['ZERO'],
    fontVariations: [
      { axisTag: 0x77676874, value: 650 },
      { axisName: 'opsz', value: 14 },
      { axisName: 'none' }
    ],
    textData: {
      characters: 'Hi\nthere',
      lines: [{ lineType: 'ORDERED_LIST', indentationLevel: 2 }, { lineType: 'PLAIN' }]
    },
    derivedTextData: {
      layoutSize: { x: 60, y: 24 },
      baselines: [{ lineHeight: 23.5, lineY: 0, position: { x: 0, y: 18 } }],
      glyphs: [{ commandsBlob: 2, position: { x: 1, y: 18 }, fontSize: 20, advance: 0.5 }]
    },
    textTruncation: 'ENDING',
    maxLines: 2,
    paragraphSpacing: 4,
    pluginData: [kalka('textDirection', 'RTL')]
  },
  {
    // A file from before derivedTextData, its layout beside the characters; a glyph whose
    // outline is missing drops them all.
    guid: guid(31),
    type: 'TEXT',
    fontName: { family: 'Inter', style: 'Light 300', postscript: '' },
    lineHeight: { value: 16, units: 'PIXELS' },
    textData: {
      characters: 'Old',
      layoutSize: { x: 30, y: 14 },
      baselines: [
        { lineHeight: 14.2, lineY: 0, position: { x: 0, y: 11 } },
        { lineHeight: 14.2, lineY: 16, position: { x: 0, y: 27 } }
      ],
      glyphs: [{ commandsBlob: 9, position: { x: 0, y: 11 }, fontSize: 12 }]
    }
  },
  {
    // Kalka's own unshaped text: one line, an offset map one entry longer than the text.
    guid: guid(32),
    type: 'TEXT',
    textData: { characters: 'ab', lines: [{ lineType: 'PLAIN' }] },
    derivedTextData: {
      baselines: [{ lineHeight: 17, lineY: 0, position: { x: 0, y: 12 } }],
      glyphs: [{ commandsBlob: 2, position: { x: 0, y: 12 }, fontSize: 14 }],
      logicalIndexToCharacterOffsetMap: [0, 7, 14]
    }
  },
  {
    guid: guid(33),
    type: 'TEXT',
    fontSize: Number.NaN,
    lineHeight: { value: 1.4, units: 'RAW' },
    letterSpacing: { value: 3, units: 'PIXELS' },
    textData: { lines: [{ lineType: 'UNORDERED_LIST' }] }
  },
  textPath(34, 1, {
    fillGeometry: [{ commandsBlob: 0 }],
    derivedTextData: {
      glyphs: [
        {
          commandsBlob: 2,
          position: { x: 5, y: 40 },
          fontSize: 12,
          firstCharacter: 0,
          advance: 0.6,
          rotation: -0.5
        }
      ]
    },
    pluginData: [kalka('textPathBox', '{"x": 2, "y": 3, "width": 90, "height": 40}')]
  }),
  textPath(35, 3, { fillGeometry: [{ commandsBlob: 0 }] }),
  textPath(36, 1, { pluginData: [kalka('textPathBox', '{"x": 1, "width": 9, "height": 9}')] })
] as NodeChange[]

describe('the engine converts records as the JavaScript conversion does', () => {
  test('edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(RECORDS))
    expect(engineMismatches(file)).toEqual([])
  })

  test('text edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(TEXT_RECORDS, BLOBS))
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
