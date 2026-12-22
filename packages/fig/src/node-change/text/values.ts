import type { TextDecoration } from '@kalka/scene-graph'

/** A measure of a text, with what it is measured in. */
interface TextMeasure {
  value: number
  units: string
}

/** The font size of a text whose record names none. */
const USUAL_FONT_SIZE = 14

const DRAWN_DECORATIONS: ReadonlySet<string | undefined> = new Set<TextDecoration>([
  'UNDERLINE',
  'STRIKETHROUGH'
])

const isDrawn = (decoration: string | undefined): decoration is TextDecoration =>
  DRAWN_DECORATIONS.has(decoration)

export const mapTextDecoration = (decoration?: string): TextDecoration =>
  isDrawn(decoration) ? decoration : 'NONE'

const shareOf = (fontSize: number, percent: number) => (percent / 100) * fontSize

/** The height of a line in pixels, or null for one that follows the font. */
export function convertLineHeight(height?: TextMeasure, fontSize = USUAL_FONT_SIZE): number | null {
  switch (height?.units) {
    case 'PERCENT':
      return shareOf(fontSize, height.value)
    // A multiple of the font size, as CSS has without a unit.
    case 'RAW':
      return height.value * fontSize
    case 'PIXELS':
      return height.value
    default:
      return null
  }
}

/** The space between letters in pixels, which a unit other than percent already is in. */
export function convertLetterSpacing(spacing?: TextMeasure, fontSize = USUAL_FONT_SIZE): number {
  const { value, units } = spacing ?? { value: 0, units: 'PIXELS' }
  return units === 'PERCENT' ? shareOf(fontSize, value) : value
}
