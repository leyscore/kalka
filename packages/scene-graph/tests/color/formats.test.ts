import { describe, expect, test } from 'bun:test'

import {
  colorDistance,
  colorToCSS,
  colorToCSSCompact,
  colorToFill,
  colorToHex,
  colorToHex8,
  colorToHexRaw,
  colorToRgba255,
  normalizeColor,
  parseColor,
  resolveOkHCLForPreview,
  resolveRGBAForPreview,
  rgba255ToColor
} from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

/** A color from channels of 0 to 255, as people write them. */
const rgb = (r: number, g: number, b: number, a = 1): Color => ({
  r: r / 255,
  g: g / 255,
  b: b / 255,
  a
})
const INK = rgb(0, 0, 0)

describe('a color written as text', () => {
  test.each<[string, Color]>([
    ['#2a9D8f', rgb(42, 157, 143)],
    ['#e63', rgb(238, 102, 51)],
    ['#2a9d8f33', rgb(42, 157, 143, 0.2)],
    ['rgb(42, 157, 143)', rgb(42, 157, 143)],
    ['rgba(42, 157, 143, 0.25)', rgb(42, 157, 143, 0.25)],
    ['teal', rgb(0, 128, 128)],
    ['no color', INK],
    ['', INK]
  ])('%p is read', (text, color) => {
    const read = parseColor(text)
    for (const channel of ['r', 'g', 'b', 'a'] as const)
      expect(read[channel]).toBeCloseTo(color[channel], 6)
  })

  test('is written in capitals, with its alpha only where it has one', () => {
    const color = rgb(42, 157, 143)
    expect([colorToHex(color), colorToHexRaw(color), colorToHex8(color)]).toEqual([
      '#2A9D8F',
      '2A9D8F',
      '#2A9D8F'
    ])
    expect(colorToHex8({ ...color, a: 0.2 })).toBe('#2A9D8F33')
    expect(colorToHex8(color, 0.2)).toBe('#2A9D8F33')
    expect(colorToHex8({ ...color, a: 0 })).toBe('#2A9D8F00')
  })

  test('is written for CSS, with spaces or without', () => {
    const [full, half] = [rgb(42, 157, 143), rgb(42, 157, 143, 0.5)]
    expect([colorToCSS(full), colorToCSS(half)]).toEqual([
      'rgb(42, 157, 143)',
      'rgba(42, 157, 143, 0.5)'
    ])
    expect([colorToCSSCompact(full), colorToCSSCompact(half)]).toEqual([
      'rgb(42,157,143)',
      'rgba(42,157,143,0.5)'
    ])
    expect(colorToCSSCompact({ ...full, a: 1 / 3 })).toBe('rgba(42,157,143,0.333)')
  })
})

test('channels go from 0 to 255 and back, rounded only on the way out', () => {
  expect(colorToRgba255({ r: 0.6, g: 0.5, b: 1, a: 0.35 })).toEqual({
    r: 153,
    g: 128,
    b: 255,
    a: 0.35
  })
  expect(rgba255ToColor(153, 128, 255, 0.35)).toEqual({ r: 0.6, g: 128 / 255, b: 1, a: 0.35 })
  expect(rgba255ToColor(51, 0, 0).a).toBe(1)
})

test('channels that are missing are black and opaque', () => {
  expect(normalizeColor()).toEqual(INK)
  expect(normalizeColor({ g: 0.7 })).toEqual({ ...INK, g: 0.7 })
  expect(normalizeColor({ r: 0.2, b: 0.3 })).toEqual({ r: 0.2, g: 0, b: 0.3, a: 1 })
  const whole = { r: 0.6, g: 0.7, b: 0.8, a: 0.9 }
  expect(normalizeColor(whole)).toEqual(whole)
})

test('a fill is as see-through as its color', () => {
  const color = rgb(42, 157, 143, 0.6)
  expect(colorToFill(color)).toEqual({ type: 'SOLID', color, opacity: 0.6, visible: true })
  expect(colorToFill('#2a9d8f')).toMatchObject({ color: { r: 42 / 255, a: 1 }, opacity: 1 })
})

test('two colors are as far apart as their channels, out of 255', () => {
  const color = rgb(42, 157, 143)
  expect(colorDistance(color, color)).toBe(0)
  expect(colorDistance(color, rgb(45, 161, 143))).toBeCloseTo(5, 6)
  expect(colorDistance(INK, rgb(255, 255, 255))).toBeCloseTo(255 * Math.sqrt(3), 6)
})

describe('a color shown on another kind of screen than its document is for', () => {
  const SKY = rgb(56, 132, 224)
  const GREEN = { r: 0, g: 1, b: 0, a: 1 }

  test.each(['srgb', 'display-p3'] as const)('is the same on a screen like it (%s)', (space) => {
    const shown = resolveRGBAForPreview(SKY, { documentColorSpace: space, colorSpace: space })
    expect(shown).toMatchObject({ color: SKY, targetSpace: space, clipped: false })
    // The document says how its numbers are read when nothing else does.
    expect(resolveRGBAForPreview(SKY, { documentColorSpace: space }).targetSpace).toBe(space)
  })

  test('has other numbers on a wider one, for the same color', () => {
    const wide = { documentColorSpace: 'srgb', colorSpace: 'display-p3' } as const
    const { color, clipped } = resolveRGBAForPreview(SKY, wide)
    // Its red is further from the edge, and its blue nearer to the middle.
    expect(color.r).toBeGreaterThan(SKY.r)
    expect(color.b).toBeLessThan(SKY.b)
    expect(clipped).toBe(false)
    const back = resolveRGBAForPreview(color, {
      documentColorSpace: 'display-p3',
      colorSpace: 'srgb'
    })
    expect(colorDistance(back.color, SKY)).toBeLessThan(0.01)
  })

  test('is cut to what a narrower one can show, and says so', () => {
    const narrow = { documentColorSpace: 'display-p3', colorSpace: 'srgb' } as const
    const { color, clipped, cssColor } = resolveRGBAForPreview(GREEN, narrow)
    expect([color.r < 0, color.g > 1, color.b < 0]).toEqual([true, true, true])
    expect([clipped, cssColor]).toEqual([true, 'rgb(0, 255, 0)'])
  })

  test('is worked out from its OkHCL values for each screen', () => {
    const vivid = { h: 145, c: 0.32, l: 0.8, a: 1 }
    const [srgb, p3] = (['srgb', 'display-p3'] as const).map((colorSpace) =>
      resolveOkHCLForPreview(vivid, { colorSpace })
    )
    expect([srgb.targetSpace, p3.targetSpace]).toEqual(['srgb', 'display-p3'])
    expect([srgb.sourceSpace, srgb.clipped]).toEqual(['oklch', true])
    for (const { color } of [srgb, p3])
      for (const channel of [color.r, color.g, color.b]) expect(channel).toBeWithin(-0.001, 1.001)
    expect(srgb.color).not.toEqual(p3.color)
  })
})
