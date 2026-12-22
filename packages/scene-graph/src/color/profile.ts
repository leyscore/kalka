import { converter, formatCss, formatRgb, inGamut, toGamut, type Color as CSSColor } from 'culori'

import type { Color } from '../primitives'
import { normalizeColor } from './normalize'

/** A color profile that a document stores its colors in, or that a surface paints with. */
export type RenderColorSpace = 'srgb' | 'display-p3'

export interface OkHCLColor {
  h: number
  c: number
  l: number
  a?: number
}

/** What a profile can do with the red, green, blue and alpha numbers that are its own. */
export interface ColorProfile {
  /** The color that these numbers are in this profile, for culori to work with. */
  read(color: Color): CSSColor
  /** Any color as numbers of this profile, past 0 to 1 where the profile does not reach it. */
  convert(color: CSSColor): Color
  /** The same, but drawn in from outside the profile the way CSS does: by lowering its chroma. */
  fit(color: CSSColor): Color
  holds(color: CSSColor): boolean
  toCSS(color: Color): string
}

function createProfile(
  mode: 'rgb' | 'p3',
  format: (color: CSSColor) => string | undefined
): ColorProfile {
  const inProfile = converter(mode)
  const drawIn = toGamut(mode, 'oklch')
  const read = ({ r, g, b, a }: Color): CSSColor => ({ mode, r, g, b, alpha: a })
  const convert = (color: CSSColor): Color => {
    const { r, g, b, alpha } = inProfile(color)
    return normalizeColor({ r, g, b, a: alpha })
  }
  return {
    read,
    convert,
    fit: (color) => convert(drawIn(color)),
    holds: inGamut(mode),
    toCSS: (color) => format(read(color)) ?? ''
  }
}

export const COLOR_PROFILES: Readonly<Record<RenderColorSpace, ColorProfile>> = {
  srgb: createProfile('rgb', formatRgb),
  'display-p3': createProfile('p3', formatCss)
}

const toOkLCH = converter('oklch')
const unit = (value: number) => Math.min(1, Math.max(0, value))

/** The same color with every number where OkHCL has it: the hue in one turn, the rest from 0. */
export function normalizeOkHCL({ h, c, l, a = 1 }: OkHCLColor): Required<OkHCLColor> {
  const turned = h % 360
  return { h: turned < 0 ? turned + 360 : turned, c: Math.max(0, c), l: unit(l), a: unit(a) }
}

export function readOkHCL(color: OkHCLColor): CSSColor {
  const { h, c, l, a } = normalizeOkHCL(color)
  return { mode: 'oklch', l, c, h, alpha: a }
}

/** The numbers that show an OkHCL color in a document stored in `colorSpace`. */
export function okhclToRGBA(color: OkHCLColor, colorSpace: RenderColorSpace = 'srgb'): Color {
  return COLOR_PROFILES[colorSpace].fit(readOkHCL(color))
}

/** The OkHCL color of numbers from a document stored in `colorSpace`. A gray has no hue, so 0. */
export function rgbaToOkHCL(color: Color, colorSpace: RenderColorSpace = 'srgb'): OkHCLColor {
  const { h = 0, c, l, alpha = color.a } = toOkLCH(COLOR_PROFILES[colorSpace].read(color))
  return normalizeOkHCL({ h, c, l, a: alpha })
}
