import { mapValues } from 'es-toolkit/object'

export interface FontFamilyStyle {
  family: string
  style: string
}

export interface ParsedFontStyle {
  weight: number
  italic: boolean
}

/** What foundries call each weight. The first name is the one that Kalka shows. */
const WEIGHT_VOCABULARY = {
  100: ['Thin', 'Hairline', 'Extra Thin', 'Ultra Thin'],
  200: ['Extra Light', 'Ultra Light'],
  300: ['Light'],
  400: ['Regular', 'Normal', 'Book', 'Roman', 'Plain'],
  500: ['Medium'],
  600: ['Semi Bold', 'Demi Bold'],
  700: ['Bold'],
  800: ['Extra Bold', 'Ultra Bold'],
  900: ['Black', 'Heavy']
} satisfies Record<number, [shown: string, ...others: string[]]>

const REGULAR = 400

export const FONT_WEIGHT_NAMES: Record<number, string> = mapValues(
  WEIGHT_VOCABULARY,
  ([shown]) => shown
)

const WEIGHT_BY_NAME = new Map<string, number>()
for (const [weight, names] of Object.entries(WEIGHT_VOCABULARY)) {
  for (const name of names) WEIGHT_BY_NAME.set(normalizeFontStyleName(name), Number(weight))
}

/** A style's name without its slant, case, spaces and dashes, so that spellings compare equal. */
export function normalizeFontStyleName(style: string): string {
  const upright = style.toLowerCase().replace(/italic|oblique/, '')
  return upright.replaceAll(/[^a-z0-9]/g, '')
}

/** Reads a style such as `Semi Bold Italic` or `W600`; one with no known weight is regular. */
export function parseFontStyle(style = ''): ParsedFontStyle {
  const name = normalizeFontStyleName(style)
  const [written] = /(?<!\d)[1-9]00(?!\d)/.exec(name) ?? []
  return {
    weight: written ? Number(written) : (WEIGHT_BY_NAME.get(name) ?? REGULAR),
    italic: /italic|oblique/i.test(style)
  }
}

export function styleToWeight(style: string | undefined): number {
  return parseFontStyle(style).weight
}

/** The family that a variable font or an optical size, like `Inter 24pt`, belongs to. */
export function normalizeFontFamily(family: string): string {
  return family.replace(/\s+(?:variable|\d+(?:pt|px|em))$/i, '')
}

/** The style as Google Fonts names its files: `regular`, `italic`, `600` or `600italic`. */
export function styleToVariant(style: string): string {
  const slant = /italic/i.test(style) ? 'italic' : ''
  const weight = styleToWeight(style)
  if (weight !== REGULAR) return `${weight}${slant}`
  return slant || 'regular'
}

/** The style as Figma names it, such as `Semi Bold Italic`, for the nearest hundred. */
export function weightToFigmaStyle(weight: number, italic = false): string {
  const shown = FONT_WEIGHT_NAMES[Math.round(weight / 100) * 100] ?? FONT_WEIGHT_NAMES[REGULAR]
  return italic ? `${shown} Italic` : shown
}

/** The style as font files name it, such as `SemiBold Italic`. */
export function weightToStyle(weight: number, italic = false): string {
  const upright = weightToFigmaStyle(weight).replaceAll(' ', '')
  return italic ? `${upright} Italic` : upright
}
