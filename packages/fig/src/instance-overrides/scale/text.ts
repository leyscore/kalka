import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { scaledNumbers, scaleVector } from './lengths'

type DerivedText = NonNullable<NodeChange['derivedTextData']>

/** A saved text layout made larger. Glyph outlines stay, as the font size is what scales them. */
function scaleSavedLayout(layout: DerivedText, factor: number): DerivedText {
  const { layoutSize, glyphs, baselines } = layout
  return {
    ...layout,
    ...scaledNumbers(layout, ['truncatedHeight'], factor),
    ...(layoutSize && { layoutSize: scaleVector(layoutSize, factor) }),
    ...(glyphs && {
      glyphs: glyphs.map((glyph) => ({
        ...glyph,
        fontSize: glyph.fontSize * factor,
        position: scaleVector(glyph.position, factor)
      }))
    }),
    ...(baselines && {
      baselines: baselines.map((line) => ({
        ...line,
        ...scaledNumbers(line, ['width', 'lineHeight', 'lineAscent', 'lineY'], factor),
        position: scaleVector(line.position, factor)
      }))
    })
  }
}

/** Makes a text's lengths larger, with those of the ranges in it that have styles of their own. */
export function scaleText(text: NodeChange, factor: number): void {
  const { textData, derivedTextData, lineHeight, letterSpacing } = text
  if (text.fontSize !== undefined) text.fontSize *= factor
  // In other units, both follow the font size.
  if (lineHeight?.units === 'PIXELS')
    text.lineHeight = { ...lineHeight, value: lineHeight.value * factor }
  if (letterSpacing?.units === 'PIXELS')
    text.letterSpacing = { ...letterSpacing, value: letterSpacing.value * factor }
  if (textData?.styleOverrideTable) {
    const styleOverrideTable = structuredClone(textData.styleOverrideTable)
    for (const style of styleOverrideTable) scaleText(style, factor)
    text.textData = { ...textData, styleOverrideTable }
  }
  if (derivedTextData) text.derivedTextData = scaleSavedLayout(derivedTextData, factor)
}
