import type { FontFamilyStyle } from '@kalka/scene-graph'

import { FONT_WEIGHT_NAMES } from '#core/text/fonts'

export type FigmaFontName = FontFamilyStyle

/** An entry of `figma.listAvailableFontsAsync()`. */
export interface FigmaFont {
  fontName: FigmaFontName
}

const REGULAR = 400

/** The weight behind a style's name in lower case, with the other names foundries use. */
const OTHER_NAMES = { 'ultra light': 200, 'demi bold': 600, 'ultra bold': 800, heavy: 900 }

const WEIGHTS = new Map([
  ...Object.entries(FONT_WEIGHT_NAMES).map(
    ([weight, name]) => [name.toLowerCase(), Number(weight)] as const
  ),
  ...Object.entries(OTHER_NAMES)
])

/** Figma's name for a style, such as "Bold Italic"; a weight without a name reads as Regular. */
export function weightToStyleName(weight: number, italic: boolean): string {
  const name = FONT_WEIGHT_NAMES[weight] ?? 'Regular'
  return italic ? `${name} Italic` : name
}

/** The weight and slant a style's name says; one Kalka does not know is regular. */
export function styleNameToWeight(style: string): { weight: number; italic: boolean } {
  const [upright, ...slanted] = style.toLowerCase().split('italic')
  const weight = WEIGHTS.get([upright, ...slanted].join('').trim())
  return { weight: weight ?? REGULAR, italic: slanted.length > 0 }
}
