import { describe, expect, test } from 'bun:test'

import { RED, solidPaint } from '#fig-tests/helpers/records'
import { nodeChangeToProps } from '#fig/node-change/convert'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'

const readText = (fields: NodeChange) =>
  nodeChangeToProps({ type: 'TEXT', textData: { characters: 'Axis' }, ...fields }, [])

test.each([
  ['Thin', 100],
  ['Light', 300],
  ['Regular', 400],
  ['Medium', 500],
  ['Semi Bold', 600],
  ['Bold', 700],
  ['ExtraBold', 800],
  ['Black', 900]
])('the style %s weighs %d', (style, weight) => {
  expect(readText({ fontName: { family: 'Inter', style } }).fontWeight).toBe(weight)
})

test('alignment and auto-sizing', () => {
  const sizing = { textAlignHorizontal: 'CENTER', textAutoResize: 'WIDTH_AND_HEIGHT' } as const

  expect(readText(sizing)).toMatchObject(sizing)
})

test('variable axes are named by their tag, packed into a number or spelled out', () => {
  const packed = [...'wght'].reduce((tag, letter) => tag * 256 + letter.charCodeAt(0), 0)
  const fontVariations = [
    { axisTag: packed, axisName: 'Weight', value: 650 },
    { axisName: 'wdth', value: 88 }
  ]

  expect(readText({ fontVariations }).fontVariations).toEqual([
    { axis: 'wght', value: 650 },
    { axis: 'wdth', value: 88 }
  ])
})

describe('OpenType features', () => {
  test.each<[NodeChange, on: string[], off?: string[]]>([
    [
      { fontVariantCommonLigatures: true, fontVariantContextualLigatures: false },
      ['LIGA'],
      ['CALT']
    ],
    [
      { fontVariantCommonLigatures: false, fontVariantContextualLigatures: true },
      ['CALT'],
      ['LIGA']
    ],
    [
      { fontVariantDiscretionaryLigatures: true, fontVariantHistoricalLigatures: false },
      ['DLIG'],
      ['HLIG']
    ],
    [{ fontVariantOrdinal: true, fontVariantSlashedZero: true }, ['ORDN', 'ZERO']],
    [{ fontVariantNumericFigure: 'OLDSTYLE' }, ['ONUM']],
    [{ fontVariantNumericSpacing: 'TABULAR' }, ['TNUM']],
    [{ fontVariantNumericFraction: 'DIAGONAL' }, ['FRAC']],
    [{ fontVariantCaps: 'SMALL' }, ['SMCP']],
    [{ fontVariantCaps: 'ALL_SMALL' }, ['SMCP', 'C2SC']],
    [{ fontVariantCaps: 'ALL_PETITE' }, ['PCAP', 'C2PC']],
    [{ toggledOnOTFeatures: ['SS01'], toggledOffOTFeatures: ['KERN'] }, ['SS01'], ['KERN']]
  ])('%j', (fields, on, off = []) => {
    const features = readText(fields).fontFeatures ?? []
    const tags = (wanted: boolean) =>
      features.filter(({ enabled }) => enabled === wanted).map(({ tag }) => tag)

    expect(tags(true)).toEqual(on)
    expect(tags(false)).toEqual(off)
  })
})

const pixels = (value: number) => ({ value, units: 'PIXELS' as const })
const translucent = solidPaint(RED, { opacity: 0.75 })

/** Figma describes a word set apart with the fields it uses for a whole text. */
describe('for a whole text and for a word of it', () => {
  test.each<[string, NodeChange, SceneNode['styleRuns'][number]['style']]>([
    [
      'variable axes',
      { fontVariations: [{ axisName: 'GRAD', value: -50 }] },
      { fontVariations: [{ axis: 'GRAD', value: -50 }] }
    ],
    [
      'features',
      { toggledOnOTFeatures: ['SS01'], fontVariantCommonLigatures: false },
      {
        fontFeatures: [
          { tag: 'LIGA', enabled: false },
          { tag: 'SS01', enabled: true }
        ]
      }
    ],
    [
      'a dotted underline',
      { textDecoration: 'UNDERLINE', textDecorationStyle: 'DOTTED' },
      { textDecoration: 'UNDERLINE', textDecorationStyle: 'DOTTED' }
    ],
    [
      'the thickness of an underline',
      { textDecorationThickness: pixels(1.5) },
      { textDecorationThickness: 1.5 }
    ],
    [
      'the paint of an underline',
      { textDecorationFillPaints: [translucent] },
      { textDecorationFills: [translucent] }
    ],
    [
      'an underline that avoids letters, from afar',
      { textUnderlineOffset: pixels(6), textDecorationSkipInk: true },
      { textUnderlineOffset: 6, textDecorationSkipInk: true }
    ],
    [
      'an underline that crosses letters',
      { textDecorationSkipInk: false },
      { textDecorationSkipInk: false }
    ]
  ])('%s', (_what, fields, style) => {
    const oneWord = {
      characters: 'Axis',
      characterStyleIDs: [0, 1, 1, 0],
      styleOverrideTable: [{ styleID: 1, ...fields }]
    }

    expect(readText(fields)).toMatchObject(style)
    expect(readText({ textData: oneWord }).styleRuns).toEqual([{ start: 1, length: 2, style }])
  })
})

test('text trimmed to its capitals', () => {
  expect(readText({ leadingTrim: 'CAP_HEIGHT' })).toMatchObject({
    text: 'Axis',
    leadingTrim: 'CAP_HEIGHT'
  })
})
