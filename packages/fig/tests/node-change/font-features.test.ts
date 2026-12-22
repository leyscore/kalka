import { describe, expect, test } from 'bun:test'

import { applyFontFeaturesToKiwi, convertFontFeatures } from '#fig/node-change/font/features'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

/** The fields written for features given as "+TNUM" when they are on, and "-TNUM" when off. */
function written(...features: string[]): NodeChange {
  const record: NodeChange = {}
  const named = features.map((name) => ({ tag: name.slice(1), enabled: name.startsWith('+') }))
  applyFontFeaturesToKiwi(record, named)
  return record
}
const TOGGLED = ['toggledOnOTFeatures', 'toggledOffOTFeatures'] as const

// Figma has a field for the figures, the capitals and the ligatures of a text, and lists of
// features for all the rest.
describe('a feature with a field of its own', () => {
  test.each<[string, NodeChange]>([
    ['+TNUM', { fontVariantNumericSpacing: 'TABULAR' }],
    ['+LNUM', { fontVariantNumericFigure: 'LINING' }],
    ['+AFRC', { fontVariantNumericFraction: 'STACKED' }],
    ['+SMCP', { fontVariantCaps: 'SMALL' }],
    ['-PNUM', { fontVariantNumericSpacing: 'NORMAL' }],
    ['-SMCP', { fontVariantCaps: 'NORMAL' }],
    ['+LIGA', { fontVariantCommonLigatures: true }],
    ['-LIGA', { fontVariantCommonLigatures: false }]
  ])('%s is written there', (feature, fields) => {
    expect(written(feature)).toMatchObject(fields)
  })

  // The file format does not know their names, and a file with them could not be written.
  test.each(['-PNUM', '-TNUM', '-LNUM', '-ONUM', '-FRAC', '-AFRC', '-SMCP', '-C2SC'])(
    '%s is not in the lists',
    (feature) => {
      for (const list of TOGGLED) expect(written(feature)[list]).toBeUndefined()
    }
  )

  test.each<[string[], NodeChange]>([
    [['+TNUM', '-PNUM'], { fontVariantNumericSpacing: 'TABULAR' }],
    [['-PNUM', '+TNUM'], { fontVariantNumericSpacing: 'TABULAR' }],
    [['+SMCP', '-C2SC'], { fontVariantCaps: 'SMALL' }]
  ])('%j has the one that is on, in any order', (features, fields) => {
    expect(written(...features)).toMatchObject(fields)
  })
})

test('other features are in the lists, if the file format knows them', () => {
  expect(written('+CASE', '-KERN')).toMatchObject({
    toggledOnOTFeatures: ['CASE'],
    toggledOffOTFeatures: ['KERN']
  })
  for (const list of TOGGLED) expect(written('+ZZZZ', '-YYYY')[list]).toBeUndefined()
})

test('features are read from both the lists and the fields', () => {
  const lists: NodeChange = { toggledOnOTFeatures: ['DLIG'], toggledOffOTFeatures: ['LIGA'] }
  expect(convertFontFeatures(lists)).toEqual([
    { tag: 'DLIG', enabled: true },
    { tag: 'LIGA', enabled: false }
  ])
  expect(convertFontFeatures(written('+TNUM', '-LIGA', '+CASE'))).toEqual([
    { tag: 'LIGA', enabled: false },
    { tag: 'TNUM', enabled: true },
    { tag: 'CASE', enabled: true }
  ])
})
