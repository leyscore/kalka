import { expect, test } from 'bun:test'

import {
  chooseLocalFontMatch,
  normalizeFontFamily,
  styleToVariant,
  styleToWeight,
  weightToFigmaStyle,
  weightToStyle
} from '#core/text/fonts'

test('a style name says a weight, however it is spelled', () => {
  const styles: Array<[string, number]> = [
    ['Thin', 100],
    ['light italic', 300],
    ['Regular', 400],
    ['Medium', 500],
    ['SemiBold', 600],
    ['Semi Bold', 600],
    ['DemiBold', 600],
    ['600 Italic', 600],
    ['BOLD', 700],
    ['ExtraBold', 800],
    ['Black', 900]
  ]
  expect(styles.map(([style]) => styleToWeight(style))).toEqual(styles.map(([, weight]) => weight))
})

test('a weight has a name, which Figma writes in two words', () => {
  const weights = [100, 200, 300, 400, 500, 600, 700, 800, 900]
  expect(weights.map((weight) => weightToStyle(weight))).toEqual([
    'Thin',
    'ExtraLight',
    'Light',
    'Regular',
    'Medium',
    'SemiBold',
    'Bold',
    'ExtraBold',
    'Black'
  ])
  expect(weightToStyle(400, true)).toBe('Regular Italic')
  expect([200, 600, 800].map((weight) => weightToFigmaStyle(weight))).toEqual([
    'Extra Light',
    'Semi Bold',
    'Extra Bold'
  ])
  expect(weightToFigmaStyle(600, true)).toBe('Semi Bold Italic')
})

test('a style has the short name font services give it', () => {
  const styles = ['Regular', 'Regular Italic', 'Light', 'SemiBold', 'Bold Italic']
  expect(styles.map(styleToVariant)).toEqual(['regular', 'italic', '300', '600', '700italic'])
})

test('a family loses the end of its name that says how its file was made', () => {
  const families: Array<[string, string]> = [
    ['Inter Variable', 'Inter'],
    ['Roboto Flex  VARIABLE', 'Roboto Flex'],
    ['DM Sans 9pt', 'DM Sans'],
    ['Noto Sans 12px', 'Noto Sans'],
    ['Custom Font 1em', 'Custom Font'],
    ['Variable Sans', 'Variable Sans'],
    ['12pt Serif', '12pt Serif'],
    ['', '']
  ]
  for (const [family, name] of families) expect(normalizeFontFamily(family)).toBe(name)
})

test('an installed face is chosen by weight and slant, never a nearby one', () => {
  const faces = ['Italic', 'Regular', 'Semi Bold', 'Bold Italic'].map((style) => ({
    family: 'Inter',
    style
  }))
  const chosen = (style?: string, family = 'Inter') =>
    chooseLocalFontMatch(faces, { family, style })?.style
  expect(chosen('SemiBold')).toBe('Semi Bold')
  expect(chosen('Bold')).toBeUndefined()
  expect(chosen('Bold Italic', 'Inter Variable')).toBe('Bold Italic')
  expect(chosen()).toBe('Regular')
  expect(chosen('Regular', 'Lato')).toBeUndefined()
})
