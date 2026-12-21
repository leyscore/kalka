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
    guid: guid(30),
    type: 'FRAME',
    name: 'Button',
    componentPropDefs: [
      { id: guid(40), name: 'Size', type: 'VARIANT', preferredValues: {} },
      { id: guid(41), name: 'Icon', type: 'INSTANCE_SWAP', initialValue: { guidValue: guid(50) } },
      {
        id: guid(42),
        name: 'Content',
        type: 'SLOT',
        description: 'Goes inside',
        preferredValues: { instanceSwapValues: [{ key: 'abc' }, { type: 'COMPONENT' }] },
        slotPropConfig: { displayByDefault: true, maxChildren: 3 }
      },
      { id: guid(43), name: '', type: 'TEXT' },
      { name: 'No id', type: 'BOOL' },
      {
        id: guid(44),
        name: 'Label',
        type: 'TEXT',
        initialValue: { textValue: { characters: 'Go' } }
      },
      { id: guid(45), name: 'Shown', type: 'BOOL', initialValue: { boolValue: false } },
      { id: guid(46), name: 'Tint', type: 'COLOR', description: '' }
    ],
    stateGroupPropertyValueOrders: [
      { property: 'Size', values: ['Small', 'Large'] },
      { property: 'Size', values: ['Ignored'] }
    ],
    publishID: { sessionID: 0xffffffff, localID: 0xffffffff },
    overrideKey: guid(60),
    symbolDescription: '',
    description: 'Only for styles',
    isSymbolPublishable: true,
    symbolLinks: [{ uri: 'https://example.com', displayName: 'Docs' }, { displayText: 'No uri' }]
  },
  {
    guid: guid(31),
    type: 'INSTANCE',
    name: '\uFEFFSize = Large ,\u00A0State=On, broken, __proto__=x',
    symbolData: { symbolID: guid(30) },
    componentPropDefs: [{ id: guid(40), name: 'Size', type: 'VARIANT' }],
    componentPropRefs: [
      { defID: guid(44), componentPropNodeField: 'TEXT_DATA' },
      { defID: guid(45), componentPropNodeField: 'VISIBLE', isDeleted: true },
      { defID: guid(41), componentPropNodeField: 'INHERIT_FILL_STYLE_ID' },
      { componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }
    ],
    componentPropAssignments: [
      { defID: guid(44), value: { textValue: { characters: 'Buy' } } },
      { defID: guid(45), varValue: { value: { boolValue: true } } },
      { defID: guid(41), varValue: { value: { symbolIdValue: { guid: guid(70) } } } },
      { defID: guid(46), varValue: { value: { textDataValue: { characters: 'Red' } } } },
      { defID: guid(47), value: { floatValue: 2 }, varValue: { value: { textValue: 'Bound' } } },
      { defID: guid(44), value: { boolValue: true } },
      { value: { boolValue: true } }
    ],
    propsAreBubbled: true,
    componentKey: 'key-1',
    sourceLibraryKey: 'lib-1',
    sharedSymbolVersion: 'v1',
    publishedVersion: 'p1'
  },
  {
    guid: guid(32),
    type: 'SYMBOL',
    name: 'Size=Small',
    componentPropDefs: [
      { id: guid(40), name: 'Size', type: 'VARIANT' },
      { id: guid(40), name: 'Renamed', type: 'VARIANT' }
    ],
    variantPropSpecs: [
      { propDefId: guid(40), value: 'Small' },
      { propDefId: guid(48) },
      { value: 'No id' }
    ],
    publishID: guid(80),
    description: 'Shown'
  },
  {
    guid: guid(33),
    type: 'SYMBOL',
    name: 'Size=Large',
    variantPropSpecs: [{ propDefId: guid(40), value: 'Large' }]
  }
] as NodeChange[]

describe('the engine converts records as the JavaScript conversion does', () => {
  test('edge cases', async () => {
    const file = new Uint8Array(await figArchiveOf(RECORDS))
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
