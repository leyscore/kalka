import { normalizeFontFamily, parseFontStyle, type FontFamilyStyle } from '@kalka/scene-graph'

export {
  FONT_WEIGHT_NAMES,
  normalizeFontFamily,
  normalizeFontStyleName,
  parseFontStyle,
  styleToVariant,
  styleToWeight,
  weightToStyle,
  type ParsedFontStyle
} from '@kalka/scene-graph'
export { weightToFigmaStyle } from '@kalka/fig/node-change'

/**
 * The installed font to draw `family` with: the style by its name, or else one of the same weight
 * and slant. Without a style, any face of the family will do, the nearest to Regular first.
 */
export function chooseLocalFontMatch<T extends FontFamilyStyle>(
  fonts: T[],
  { family, style }: { family: string; style?: string }
): T | undefined {
  const wanted = parseFontStyle(style)
  for (const name of new Set([family, normalizeFontFamily(family)])) {
    const faces = fonts
      .filter((font) => font.family === name)
      .map((font) => ({ font, ...parseFontStyle(font.style) }))
    const upright = faces.filter(({ italic }) => italic === wanted.italic)
    const face =
      faces.find(({ font }) => font.style === style) ??
      upright.find(({ weight }) => weight === wanted.weight) ??
      (style ? undefined : (upright.at(0) ?? faces.at(0)))
    if (face) return face.font
  }
  return undefined
}
