import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { scaledNumbers, scaleVector } from './lengths'

const LENGTHS = ['fontSize', 'paragraphSpacing', 'paragraphIndent', 'listSpacing'] as const
const LENGTHS_IN_UNITS = [
  'lineHeight',
  'letterSpacing',
  'textDecorationThickness',
  'textUnderlineOffset'
] as const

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
  const { textData, derivedTextData } = text
  Object.assign(text, scaledNumbers(text, LENGTHS, factor))
  for (const field of LENGTHS_IN_UNITS) {
    const length = text[field]
    // In other units, they follow the font size.
    if (length?.units === 'PIXELS')
      Object.assign(text, { [field]: { ...length, ...scaledNumbers(length, ['value'], factor) } })
  }
  if (textData?.styleOverrideTable) {
    const styleOverrideTable = structuredClone(textData.styleOverrideTable)
    for (const style of styleOverrideTable) scaleText(style, factor)
    text.textData = { ...textData, styleOverrideTable }
  }
  if (derivedTextData) text.derivedTextData = scaleSavedLayout(derivedTextData, factor)
}
