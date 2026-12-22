import { clamp } from 'es-toolkit/math'
import { convertToHsb, convertToHsl, convertToRgb } from 'reka-ui'
import type { Color as RekaColor, HSBColor, HSLColor, RGBColor } from 'reka-ui'

import { rgba255ToColor } from '@kalka/scene-graph/color'
import type { OkHCLColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import type {
  HSBChannel,
  HSLChannel,
  OkHCLChannel,
  RGBChannel
} from '#vue/controls/color-model/types'

const unit = (value: number) => clamp(value, 0, 1)
const percent = (value: number) => clamp(value, 0, 100)
/** A hue on the wheel, from 0 to 360, whatever number of turns `degrees` makes. */
const wheel = (degrees: number) => {
  const rest = degrees % 360
  return rest < 0 ? rest + 360 : rest
}

export const toPercent = (fraction: number): number => Math.round(fraction * 100)
export const fromPercent = (value: number): number => unit(value / 100)

/** A scene color as Reka's sliders and areas read it. Channels keep their decimals. */
export function toReka({ r, g, b, a }: Color): RGBColor {
  return { space: 'rgb', r: r * 255, g: g * 255, b: b * 255, alpha: a }
}

export function fromReka(color: RekaColor): Color {
  const { r, g, b, alpha } = convertToRgb(color)
  return rgba255ToColor(r, g, b, alpha)
}

export const toHSL = (color: Color): HSLColor => convertToHsl(toReka(color))
export const toHSB = (color: Color): HSBColor => convertToHsb(toReka(color))

/**
 * Each edit below returns the color with one channel moved. A gray has no hue and black or white
 * no saturation, so where the slider moved would show nothing, the edit makes the change visible.
 */
export function editHue(color: Color, degrees: number): Color {
  const hsb = toHSB(color)
  return fromReka({ ...hsb, h: wheel(degrees), s: hsb.s || 100, b: hsb.b || 100 })
}

export function editAlpha(color: Color, alpha: number): Color {
  return { ...color, a: unit(alpha) }
}

export function editRGB(color: Color, channel: RGBChannel, value: number): Color {
  return { ...color, [channel]: unit(value / 255) }
}

export function editHSL(color: Color, channel: HSLChannel, value: number): Color {
  const hsl = toHSL(color)
  if (channel === 'h') return fromReka({ ...hsl, h: wheel(value) })
  const edited = { ...hsl, [channel]: percent(value) }
  const leavesGray = channel === 's' && hsl.s === 0 && edited.s > 0
  if (leavesGray && (hsl.l <= 0 || hsl.l >= 100)) edited.l = 50
  return fromReka(edited)
}

export function editHSB(color: Color, channel: HSBChannel, value: number): Color {
  const moved = channel === 'h' ? wheel(value) : percent(value)
  return fromReka({ ...toHSB(color), [channel]: moved })
}

/** What each OkHCL channel can hold. Chroma has no upper bound: a wide-gamut color has more. */
const OKHCL_RANGE: Record<OkHCLChannel, (value: number) => number> = {
  h: wheel,
  c: (value) => Math.max(0, value),
  l: unit,
  a: unit
}

export function okhclPatch(channel: OkHCLChannel, value: number): Partial<OkHCLColor> {
  return { [channel]: OKHCL_RANGE[channel](value) }
}

/** The color with every channel inside its range, and opaque where no alpha is given. */
export function normalizeOkHCL({ h, c, l, a = 1 }: OkHCLColor): Required<OkHCLColor> {
  return {
    h: OKHCL_RANGE.h(h),
    c: OKHCL_RANGE.c(c),
    l: OKHCL_RANGE.l(l),
    a: OKHCL_RANGE.a(a)
  }
}
