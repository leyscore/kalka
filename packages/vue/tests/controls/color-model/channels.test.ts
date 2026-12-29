import { describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import type { OkHCLColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import {
  applySolidFillColor,
  applySolidStrokeColor,
  BUILT_IN_COLOR_FORMATS,
  fromPercent,
  toPercent,
  useColorModel,
  type UseColorModelOptions
} from '@kalka/vue'

const PLUM: Color = { r: 0.6, g: 0.2, b: 0.4, a: 0.35 }
const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 }
const PICKED: OkHCLColor = { h: 340, c: 0.13, l: 0.5, a: 0.35 }

/** A color model that writes down the edits it reports. */
function picker(options: Partial<UseColorModelOptions> = {}) {
  const edits: Color[] = []
  const color = ref(PLUM)
  const onUpdate = (next: Color) => edits.push(next)
  return { edits, color, model: useColorModel({ color, onUpdate, ...options }) }
}

const rounded = (color: object) =>
  Object.fromEntries(
    Object.entries(color).map(([key, value]) => [
      key,
      typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value
    ])
  )

describe('a color in a picker', () => {
  test('reads in every format, and follows the color', () => {
    const { model, color } = picker()
    expect(model.hex.value).toBe('993366')
    expect(rounded(model.rgb.value)).toEqual({ space: 'rgb', r: 153, g: 51, b: 102, alpha: 0.35 })
    expect(rounded(model.hsl.value)).toMatchObject({ h: 330, s: 50, l: 40 })
    expect(rounded(model.hsb.value)).toMatchObject({ h: 330, s: 66.6667, b: 60 })
    expect(model.okhcl.value.a).toBeCloseTo(0.35, 6)
    color.value = WHITE
    expect(model.hex.value).toBe('FFFFFF')
  })

  test('keeps its decimals through the sliders, which report nothing until it moves', () => {
    const fine = { r: 0.4321, g: 0.8765, b: 0.1357, a: 0.2468 }
    const { model, edits } = picker({ color: fine })
    const back = model.updateFromReka(model.rekaColor.value)
    expect(rounded(back)).toEqual(fine)
    const plum = picker()
    plum.model.updateAlpha(PLUM.a)
    plum.model.updateColor({ ...PLUM })
    expect([...edits, ...plum.edits].filter((edit) => rounded(edit).r !== fine.r)).toEqual([])
  })

  test('keeps its alpha when its hex is typed', () => {
    const { model, edits } = picker()
    const typed = { r: 1, g: 204 / 255, b: 0, a: 0.35 }
    expect([model.updateHex('FFCC00'), model.updateHex('#ffcc00')]).toEqual([typed, typed])
    expect(edits).toEqual([typed, typed])
  })
})

describe('moving one channel', () => {
  test('stops at the ends of its range', () => {
    const { model } = picker()
    expect([model.updateAlpha(-1).a, model.updateAlpha(9).a]).toEqual([0, 1])
    expect(model.updateRGBChannel('g', 999)).toEqual({ ...PLUM, g: 1 })
    expect(model.updateRGBChannel('r', -5)).toEqual({ ...PLUM, r: 0 })
    expect(rounded(model.updateHSLChannel('l', 150))).toEqual({ ...WHITE, a: 0.35 })
    expect(rounded(model.updateHSBChannel('b', -1))).toEqual({ r: 0, g: 0, b: 0, a: 0.35 })
  })

  test('goes round the wheel for a hue', () => {
    const { model } = picker()
    const turned = rounded(model.updateHue(120))
    expect(turned).toEqual({ r: 0.2, g: 0.6, b: 0.2, a: 0.35 })
    for (const hue of [-240, 480]) {
      expect(rounded(model.updateHue(hue))).toEqual(turned)
      expect(rounded(model.updateHSLChannel('h', hue))).toEqual(turned)
      expect(rounded(model.updateHSBChannel('h', hue))).toEqual(turned)
    }
  })

  test('shows on white and grays too, which have no hue of their own', () => {
    const { model } = picker({ color: WHITE })
    expect(rounded(model.updateHue(240))).toEqual({ r: 0, g: 0, b: 1, a: 1 })
    const { r, g, b } = model.updateHSLChannel('s', 60)
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeCloseTo(0.6, 6)
  })
})

describe('OkHCL channels', () => {
  test('are the ones picked, and edits go to whoever keeps them', () => {
    const patches: Partial<OkHCLColor>[] = []
    const onUpdateOkHCL = (patch: Partial<OkHCLColor>) => void patches.push(patch)
    const { model, edits } = picker({ okhcl: PICKED, onUpdateOkHCL })
    expect(model.okhcl.value).toEqual(PICKED)
    expect(model.updateOkHCLChannel('h', -15)).toEqual({ ...PICKED, h: 345 })
    model.updateOkHCLChannel('c', -0.2)
    model.updateOkHCLChannel('l', 1.4)
    model.updateOkHCLChannel('a', -3)
    model.updateOkHCLChannel('l', 0.5)
    expect(patches).toEqual([{ h: 345 }, { c: 0 }, { l: 1 }, { a: 0 }])
    expect(edits).toEqual([])
  })

  test('change the color itself when nobody keeps them', () => {
    const { model, edits } = picker()
    model.updateOkHCLChannel('l', model.okhcl.value.l + 0.2)
    expect(edits).toHaveLength(1)
    expect(edits[0].g).toBeGreaterThan(PLUM.g)
    expect(edits[0].a).toBeCloseTo(PLUM.a, 6)
  })
})

test('sliders show where they lead, from one end to the other', () => {
  const { model } = picker({ okhcl: PICKED })
  const { sliderGradient, okhclSliderGradient, okhclSliderPreview, sliderPreview } = model
  const { hslLightness, hsbBrightness } = sliderGradient.value
  expect(hslLightness).toMatch(/to right, rgba\(0, 0, 0, 0.35\), .+, rgba\(255, 255, 255, 0.35\)/)
  expect(hsbBrightness).toContain('to right, rgba(0, 0, 0, 0.35)')
  expect(okhclSliderGradient.value.okhclLightness).toMatch(/rgba\(0, 0, 0.+rgba\(255, 255, 255/)
  expect(okhclSliderGradient.value.okhclChroma.match(/rgba\(/g)).toHaveLength(2)
  expect(okhclSliderPreview.value.okhclHue.a).toBeCloseTo(0.35, 6)
  expect(rounded(sliderPreview.value.hue)).toEqual({ r: 1, g: 0, b: 0.5, a: 0.35 })
})

test('the format shown is the picker’s own, unless someone else keeps it', () => {
  expect(BUILT_IN_COLOR_FORMATS).toEqual(['hex', 'rgb', 'hsl', 'hsb', 'okhcl'])
  expect(picker().model.format.value).toBe('rgb')
  const own = picker({ defaultFormat: 'hex' }).model
  own.setFormat('hsb')
  expect(own.format.value).toBe('hsb')

  const asked: string[] = []
  const format = ref('hsl')
  const kept = picker({ format, onFormatChange: (next) => asked.push(next) }).model
  kept.setFormat('hex')
  kept.setFormat('hsl')
  expect([kept.format.value, ...asked]).toEqual(['hsl', 'hex'])
  format.value = 'hex'
  expect(kept.format.value).toBe('hex')
})

test('a percentage is whole, and never outside the slider', () => {
  expect([toPercent(0.456), fromPercent(46), fromPercent(120), fromPercent(-4)]).toEqual([
    46, 0.46, 1, 0
  ])
})

test('a solid paint is as see-through as the new alpha put on it', () => {
  const fill = { type: 'SOLID', color: WHITE, opacity: 1, visible: false } as const
  expect(applySolidFillColor(fill, PLUM)).toEqual({ ...fill, color: PLUM, opacity: 0.35 })
  expect(applySolidStrokeColor(PLUM)).toEqual({ color: PLUM, opacity: 0.35 })
})

test('a solid paint keeps its own opacity when only its color changes', () => {
  const faded = { type: 'SOLID', color: WHITE, opacity: 0.4, visible: true } as const
  const red = { r: 1, g: 0, b: 0, a: 1 }
  expect(applySolidFillColor(faded, red)).toEqual({ ...faded, color: red })
})
