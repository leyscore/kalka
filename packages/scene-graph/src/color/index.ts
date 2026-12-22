import { converter, differenceEuclidean, formatHex, formatHex8, formatRgb } from 'culori'
import { mapValues } from 'es-toolkit/object'

import { BLACK } from '../constants'
import type { Color } from '../primitives'
import { parseCSSColor } from './parse'

export * from './contrast'
export * from './management'
export { normalizeColor } from './normalize'
export * from './okhcl'
export type { RenderColorSpace } from './profile'

const toRGB = converter('rgb')
/** The distance between two sRGB colors, whose alpha does not count. */
const distance = differenceEuclidean('rgb')

/** A color as culori takes it, without its alpha unless one is given. */
function css({ r, g, b }: Color, alpha?: number) {
  return { mode: 'rgb', r, g, b, alpha } as const
}

/** Reads any CSS color as sRGB, or gives null for a text that is no color. */
export function tryParseColor(input: string): Color | null {
  const color = parseCSSColor(input)
  if (!color) return null
  const { r, g, b, alpha = 1 } = toRGB(color)
  return { r, g, b, a: alpha }
}

/** Reads any CSS color as sRGB, with black for a text that is no color. */
export function parseColor(input: string): Color {
  return tryParseColor(input) ?? { ...BLACK }
}

/** `#RRGGBB`, whatever the alpha. */
export function colorToHex(color: Color): string {
  return formatHex(css(color)).toUpperCase()
}

/** `RRGGBB`, whatever the alpha. */
export function colorToHexRaw(color: Color): string {
  return colorToHex(color).replace('#', '')
}

/** `#RRGGBBAA`, or `#RRGGBB` when the color is opaque. */
export function colorToHex8(color: Color, alpha = color.a): string {
  return alpha >= 1 ? colorToHex(color) : formatHex8(css(color, alpha)).toUpperCase()
}

/** The color as designers count it: whole channels up to 255, but alpha still up to 1. */
export function colorToRgba255({ r, g, b, a }: Color): Color {
  return { ...mapValues({ r, g, b }, (channel) => Math.round(channel * 255)), a }
}

export function rgba255ToColor(red: number, green: number, blue: number, a = 1): Color {
  const [r, g, b] = [red, green, blue].map((channel) => channel / 255)
  return { r, g, b, a }
}

export function colorToCSS(color: Color): string {
  return formatRgb(css(color, color.a))
}

/** The shortest `rgb()` or `rgba()` for a color, without spaces. */
export function colorToCSSCompact(color: Color): string {
  const { r, g, b, a } = colorToRgba255(color)
  const alpha = Number(a.toFixed(3))
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`
}

/** A visible solid paint, as opaque as its color. */
export function colorToFill(source: string | Color) {
  const { r, g, b, a } = typeof source === 'string' ? parseColor(source) : source
  return { type: 'SOLID' as const, color: { r, g, b, a }, opacity: a, visible: true }
}

/** How far apart two colors are in sRGB, where each channel spans 255. */
export function colorDistance(first: Color, second: Color): number {
  return distance(css(first), css(second)) * 255
}
