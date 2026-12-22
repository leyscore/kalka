import { describe, expect, test } from 'bun:test'

import { RED, recordFor, solidPaint } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'

type TextStyle = SceneNode['styleRuns'][number]['style']

const on = (...tags: string[]) => tags.map((tag) => ({ tag, enabled: true }))
const off = (...tags: string[]) => tags.map((tag) => ({ tag, enabled: false }))
/** Four letters read as one number, the way fonts name their axes. */
const axisTag = (name: string) => Buffer.from(name).readUInt32BE()

describe('a text, or a word of it, is written with', () => {
  test.each<[string, TextStyle, NodeChange]>([
    [
      'variable axes',
      { fontVariations: [{ axis: 'wdth', value: 88 }] },
      { fontVariations: [{ axisTag: axisTag('wdth'), axisName: 'wdth', value: 88 }] }
    ],
    [
      'a wavy underline',
      { textDecoration: 'UNDERLINE', textDecorationStyle: 'WAVY' },
      { textDecoration: 'UNDERLINE', textDecorationStyle: 'WAVY' }
    ],
    [
      'its thickness',
      { textDecorationThickness: 1.5 },
      { textDecorationThickness: { value: 1.5, units: 'PIXELS' } }
    ],
    [
      'its paint',
      { textDecorationFills: [solidPaint(RED)] },
      { textDecorationFillPaints: [solidPaint(RED)] }
    ],
    [
      'ligatures',
      { fontFeatures: off('LIGA', 'CALT') },
      { fontVariantCommonLigatures: false, fontVariantContextualLigatures: false }
    ],
    [
      'rare ligatures',
      { fontFeatures: [...on('DLIG'), ...off('HLIG')] },
      { fontVariantDiscretionaryLigatures: true, fontVariantHistoricalLigatures: false }
    ],
    [
      'ordinals and slashed zeros',
      { fontFeatures: on('ORDN', 'ZERO') },
      { fontVariantOrdinal: true, fontVariantSlashedZero: true }
    ],
    [
      'the shape of its numbers',
      { fontFeatures: on('ONUM', 'TNUM', 'FRAC') },
      {
        fontVariantNumericFigure: 'OLDSTYLE',
        fontVariantNumericSpacing: 'TABULAR',
        fontVariantNumericFraction: 'DIAGONAL'
      }
    ],
    ['small capitals', { fontFeatures: on('SMCP') }, { fontVariantCaps: 'SMALL' }],
    ['only small capitals', { fontFeatures: on('SMCP', 'C2SC') }, { fontVariantCaps: 'ALL_SMALL' }],
    [
      'only petite capitals',
      { fontFeatures: on('PCAP', 'C2PC') },
      { fontVariantCaps: 'ALL_PETITE' }
    ],
    [
      'other features',
      { fontFeatures: [...on('SS01'), ...off('KERN')] },
      { toggledOnOTFeatures: ['SS01'], toggledOffOTFeatures: ['KERN'] }
    ]
  ])('%s', (_what, style, record) => {
    expect(recordFor('TEXT', { text: 'Axis', ...style })).toMatchObject(record)

    const oneWord = recordFor('TEXT', { text: 'Axis', styleRuns: [{ start: 0, length: 2, style }] })
    expect(oneWord.textData?.styleOverrideTable).toMatchObject([record])
  })
})

test('contextual alternates are on unless a text turns them off', () => {
  expect(recordFor('TEXT', { text: 'Axis', fontFeatures: on('SMCP') })).toMatchObject({
    fontVariantContextualLigatures: true
  })
})

test.each([
  [24, { value: 24, units: 'PIXELS' }],
  [null, undefined]
] as const)('a line height of %p', (lineHeight, written) => {
  expect(recordFor('TEXT', { text: 'Axis', lineHeight }).lineHeight).toEqual(written)
})

test('a text trimmed to its capitals', () => {
  expect(recordFor('TEXT', { leadingTrim: 'CAP_HEIGHT' }).leadingTrim).toBe('CAP_HEIGHT')
})

// Some fonts are installed under names Figma does not know.
test.each([
  ['DM Sans 9pt', 'DM Sans'],
  ['DM Sans 18px', 'DM Sans'],
  ['Roboto Variable', 'Roboto'],
  ['Inter', 'Inter']
])('the font %s is named %s', (fontFamily, family) => {
  const record = recordFor('TEXT', { text: 'Axis', fontFamily })

  expect(record.fontName?.family).toBe(family)
  expect(record.derivedTextData?.fontMetaData?.map(({ key }) => key.family)).toEqual([family])
})

test('a text is written with the layout Figma expects to find: lines, size and fonts', () => {
  const record = recordFor('TEXT', {
    text: 'Bold and\nregular',
    width: 150,
    height: 40,
    fontFamily: 'Roboto',
    fontWeight: 400,
    styleRuns: [
      { start: 0, length: 4, style: { fontWeight: 700 } },
      { start: 5, length: 11, style: {} }
    ]
  })

  expect(record.fontName).toMatchObject({ family: 'Roboto', style: 'Regular' })
  expect(record.textUserLayoutVersion).toBe(4)
  expect(record.textData).toMatchObject({
    characters: 'Bold and\nregular',
    lines: [{ lineType: 'PLAIN' }, { lineType: 'PLAIN' }]
  })
  expect(record.derivedTextData?.layoutSize).toEqual({ x: 150, y: 40 })
  const fonts = record.derivedTextData?.fontMetaData?.map(({ key, fontWeight, fontStyle }) => [
    key.family,
    key.style,
    fontWeight,
    fontStyle
  ])
  expect(fonts?.toSorted()).toEqual([
    ['Roboto', 'Bold', 700, 'NORMAL'],
    ['Roboto', 'Regular', 400, 'NORMAL']
  ])
})

test('a weight goes by the name Figma gives it', () => {
  const record = recordFor('TEXT', { text: 'Axis', fontFamily: 'Inter', fontWeight: 600 })

  expect(record.fontName?.style).toBe('Semi Bold')
  expect(record.derivedTextData?.fontMetaData?.[0].key.style).toBe('Semi Bold')
})
