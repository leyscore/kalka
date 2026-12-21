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
  },
  {
    guid: guid(10),
    type: 'FRAME',
    parentIndex: { guid: guid(2), position: 'a' },
    pluginData: [
      kalka('htmlTag', 'section'),
      kalka('htmlClasses', '["card  md:px-4", "card", "bad\\"one", "w-1/2"]'),
      kalka('keptHTML', '[{"html":"<script></script>","after":null,"inHead":true,"x":1}]'),
      kalka('style', '{"width":"50%","width":"60%","__proto__":"x"}'),
      kalka(
        'shader',
        '{"preset":"warp","colors":[{"r":1,"g":0,"b":0,"a":1}],"speed":0.5,"params":{"a":0.2}}'
      ),
      kalka('librarySource', '{"identity":{"libraryId":"l","assetKey":"k","revisionId":"r"}}'),
      kalka('exportSettings', '[{"scale":5000,"format":"webp"}]'),
      { pluginID: 'open-pencil', key: 'note', value: 'old id' },
      { pluginID: 'open-pencil', key: 'note', value: 'old id' },
      { pluginID: 'other', key: 'note' }
    ],
    pluginRelaunchData: [
      { pluginID: 'other', command: 'open', message: 'Open', isDeleted: false },
      { pluginID: 'other', command: 'open', message: 'Open', isDeleted: false }
    ],
    developerRelatedLinks: [
      { linkName: 'Storybook', linkUrl: 'https://example.com/story' },
      { linkUrl: 'HTTPS:example.com' },
      { linkName: 'Mail', linkUrl: 'mailto:a@b.c' },
      { linkName: 'Broken', linkUrl: 'https://exa mple.com' }
    ],
    exportSettings: [{ imageType: 'PNG', constraint: { type: 'CONTENT_SCALE', value: 2 } }]
  },
  {
    guid: guid(11),
    type: 'INSTANCE',
    size: { x: 10, y: 20 },
    pluginData: [
      kalka('shader', '{"preset":"warp","colors":[],"speed":"fast","params":{}}'),
      kalka('style', '["only"]'),
      kalka('htmlTag', 'marquee'),
      kalka('exportSettings', '[{"scale":1,"format":"gif"}]')
    ],
    exportSettings: [
      { imageType: 'SVG' },
      { imageType: 'JPEG', constraint: { type: 'CONTENT_WIDTH', value: 300 } },
      { imageType: 'MP4' }
    ],
    symbolData: {
      symbolID: guid(10),
      uniformScaleFactor: 2,
      symbolOverrides: [{ guidPath: { guids: [guid(3)] }, fillGeometry: [{ commandsBlob: 0 }] }]
    },
    derivedSymbolData: [
      {
        guidPath: { guids: [guid(4)] },
        fillGeometry: [{ commandsBlob: 0, windingRule: 'NONZERO' }]
      }
    ],
    fillGeometry: [{ commandsBlob: 1 }, { commandsBlob: 7 }],
    vectorData: { vectorNetworkBlob: 1, normalizedSize: { x: 1, y: 1 } },
    derivedSymbolDataLayoutVersion: 3
  }
] as NodeChange[]

/** The blobs the records above name; index 7 is missing on purpose. */
const BLOBS = [new Uint8Array([1, 2, 3, 4, 5]), new Uint8Array([9])]

describe('the engine converts records as the JavaScript conversion does', () => {
  test('edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(RECORDS, BLOBS))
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
