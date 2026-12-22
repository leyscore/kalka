import { describe, expect, test } from 'bun:test'

import { compositeOver, contrastRatio, readableForeground } from '@kalka/scene-graph/color'
import { parseCSSColor } from '@kalka/scene-graph/css'

import { expectDefined } from '../helpers/assert'

const css = (value: string) => expectDefined(parseCSSColor(value), value)
const [BLACK, WHITE] = [css('#000000'), css('#ffffff')]

// Ratios of the WCAG 2 formula, whatever the order of the two colors.
test.each([
  ['#000000', '#ffffff', 21],
  ['#ffffff', '#ffffff', 1],
  ['#949494', '#ffffff', 3.033]
])('the contrast of %s and %s is %d', (one, other, ratio) => {
  expect(contrastRatio(css(one), css(other))).toBeCloseTo(ratio, 3)
  expect(contrastRatio(css(other), css(one))).toBeCloseTo(ratio, 3)
})

describe('a color over another', () => {
  test('mixes with it as far as it is transparent, into an opaque color', () => {
    const gray = { r: 0.5, g: 0.5, b: 0.5, a: 1 }
    expect(compositeOver({ ...BLACK, a: 0.5 }, WHITE)).toEqual(gray)
  })

  test('mixes by a given opacity instead', () => {
    const mixed = compositeOver(BLACK, WHITE, 0.4)
    for (const channel of [mixed.r, mixed.g, mixed.b]) expect(channel).toBeCloseTo(0.6, 10)
    expect(contrastRatio(mixed, WHITE)).toBeCloseTo(2.849, 3)
    expect(compositeOver(BLACK, WHITE, 0)).toEqual(WHITE)
  })
})

test.each([
  ['#eb574a', 'black', BLACK],
  ['#2563eb', 'white', WHITE],
  ['#949494', 'black', BLACK]
])('text on %s is best in %s', (background, _, best) => {
  expect(readableForeground(css(background))).toEqual(best)
})
