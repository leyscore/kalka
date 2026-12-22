import { describe, expect, test } from 'bun:test'

import {
  deriveCSSName,
  parseCSSName,
  tokenNumberToCSS,
  tokenSlug,
  variableCSSNames,
  variableUnit
} from '@kalka/dom-css/export'
import type { Variable } from '@kalka/scene-graph'

function variable(name: string, more: Partial<Variable> = {}): Variable {
  return {
    id: name,
    name,
    collectionId: 'c',
    type: 'FLOAT',
    valuesByMode: { m: 8 },
    description: '',
    hiddenFromPublishing: false,
    ...more
  }
}

const color = { type: 'COLOR' } as const
const only = (...scopes: NonNullable<Variable['scopes']>): Partial<Variable> => ({ scopes })

describe('the CSS name of a token', () => {
  test.each<[name: string, more: Partial<Variable>, css: string]>([
    // Tailwind makes utilities from its own prefixes, found from what the token is for.
    ['Gray/50', color, 'color-gray-50'],
    ['Card', only('CORNER_RADIUS'), 'radius-card'],
    ['Heading', only('FONT_SIZE'), 'text-heading'],
    ['Bold', only('FONT_STYLE'), 'font-weight-bold'],
    ['Brand', { type: 'STRING', scopes: ['FONT_FAMILY'] }, 'font-brand'],
    // The first group of the name can say it, in place of a scope or on top of one.
    ['Space/small', {}, 'spacing-small'],
    ['Colors/Brand primary', color, 'color-brand-primary'],
    // A token that is for something else, or for several things, has no prefix.
    ['Elevation/1', {}, 'elevation-1'],
    ['Fade', only('OPACITY'), 'fade'],
    ['Mixed', only('GAP', 'CORNER_RADIUS'), 'mixed'],
    // Custom properties take any letter, but no emoji.
    ['Цвет/фон', color, 'color-цвет-фон'],
    ['🎨', color, 'color-token'],
    // Tailwind writes 2xl and h1 in one piece.
    ['Text/2xl', only('FONT_SIZE'), 'text-2xl'],
    ['Heading/H1', only('FONT_SIZE'), 'text-heading-h1'],
    ['brandPrimary', color, 'color-brand-primary'],
    // A group is not said twice where the token repeats it.
    ['Gap/gap-1', {}, 'gap-1'],
    ['Gap/gap-1', only('GAP'), 'spacing-gap-1'],
    ['Blue/Blue', color, 'color-blue'],
    ['Gap/gapless', {}, 'gap-gapless']
  ])('of %s with %p is %s', (name, more, css) => {
    expect(deriveCSSName(variable(name, more))).toBe(css)
  })

  test('keeps the digits of a slug on their letter', () => {
    expect(tokenSlug('M3')).toBe('m3')
  })

  test.each([
    ['var(--color-primary)', 'color-primary'],
    ['var(--ui-bg, #fff)', 'ui-bg'],
    ['--ui-primary', 'ui-primary'],
    ['rounded-xs', undefined],
    ['theme.colors.primary', undefined],
    ['var(--a) var(--b)', undefined]
  ])('read from the code %s is %p', (code, name) => {
    expect(parseCSSName(code)).toBe(name)
  })

  test('is the one a designer gave for the web, for the first token that has it', () => {
    const forWeb = (WEB: string) => ({ ...color, codeSyntax: { WEB } })
    const names = variableCSSNames([
      variable('Info', forWeb('--ui-info')),
      variable('Success', forWeb('var(--ui-info)')),
      // A class is not the name of a custom property.
      variable('Colors/Info', forWeb('text-info')),
      variable('Info ', color)
    ])
    expect(Array.from(names.values())).toEqual([
      'ui-info',
      'color-success',
      'color-info',
      'color-info-2'
    ])
  })
})

describe('the unit of a number', () => {
  test.each<[name: string, more: Partial<Variable>, unit: ReturnType<typeof variableUnit>]>([
    ['Space/small', {}, 'px'],
    ['Anything', {}, 'px'],
    ['Space/small', { unit: 'rem' }, 'rem'],
    ['Fade', only('OPACITY'), 'none'],
    ['Bold', only('FONT_STYLE'), 'none'],
    ['Weight/bold', {}, 'none'],
    ['Gray', color, 'none']
  ])('of %s with %p is %s', (name, more, unit) => {
    expect(variableUnit(variable(name, more))).toBe(unit)
  })

  // Lengths are stored in pixels, whatever they are written in.
  test.each<[stored: number, unit: Parameters<typeof tokenNumberToCSS>[1], css: string]>([
    [24, 'rem', '1.5rem'],
    [0.5, 'rem', '0.03125rem'],
    [8, 'px', '8px'],
    [0, 'px', '0'],
    [150, 'ms', '150ms'],
    [0.1 + 0.2, 'none', '0.3']
  ])('%p in %s is written %s', (stored, unit, css) => {
    expect(tokenNumberToCSS(stored, unit)).toBe(css)
  })
})
