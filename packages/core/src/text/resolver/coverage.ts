import { uniqBy } from 'es-toolkit/array'

import type { SceneNode } from '@kalka/scene-graph'

import type { FontFallbackScript } from '#core/text/fallbacks'
import { fontFallbackScriptForCharacter, textLanguageAt } from '#core/text/script'

/** What is read of a line CanvasKit shaped: its glyphs, and where in the text each comes from. */
export interface ObservedShapedLine {
  textRange: { last: number }
  runs: Array<{ glyphs: Uint16Array; offsets: Uint32Array }>
}

/** A character no loaded font drew, and where it stands in the layer's text. */
export interface MissingGlyphOccurrence {
  character: string
  utf16Start: number
}

/** The glyph fonts draw for characters they do not have. */
const NO_GLYPH = 0

function utf8Length(character: string): number {
  const codePoint = character.codePointAt(0) ?? 0
  if (codePoint < 0x80) return 1
  if (codePoint < 0x800) return 2
  return codePoint < 0x10000 ? 3 : 4
}

/**
 * The characters of `text` that shaping found no glyph for. When `text` is not the layer's own,
 * as with a text case, `sourceOffsets` says where each of its characters comes from.
 */
export function missingGlyphOccurrences(
  text: string,
  lines: readonly ObservedShapedLine[],
  sourceOffsets?: readonly number[]
): MissingGlyphOccurrence[] {
  const missing = new Set<number>()
  for (const { glyphs, offsets } of lines.flatMap(({ runs }) => runs))
    for (const [index, glyph] of glyphs.entries())
      if (glyph === NO_GLYPH) missing.add(offsets[index])
  if (missing.size === 0) return []

  const characters = Array.from(text)
  const bytes = characters.reduce((length, character) => length + utf8Length(character), 0)
  // CanvasKit builds count offsets in bytes or in UTF-16 units; the end of the text tells which.
  const inBytes = bytes === text.length || lines.at(-1)?.textRange.last !== text.length
  const found: MissingGlyphOccurrence[] = []
  let shapedStart = 0
  let utf16Start = 0
  for (const [index, character] of characters.entries()) {
    if (missing.has(shapedStart))
      found.push({ character, utf16Start: sourceOffsets?.[index] ?? utf16Start })
    shapedStart += inBytes ? utf8Length(character) : character.length
    utf16Start += character.length
  }
  return uniqBy(found, (occurrence) => `${occurrence.utf16Start}\0${occurrence.character}`)
}

/** Missing characters by the script to load a font of; those no script has are left out. */
export function missingGlyphsByScript(
  occurrences: readonly MissingGlyphOccurrence[],
  node: Pick<SceneNode, 'styleRuns' | 'textLanguage'>
): Map<FontFallbackScript, string[]> {
  const scripts = new Map<FontFallbackScript, string[]>()
  for (const { character, utf16Start } of occurrences) {
    const script = fontFallbackScriptForCharacter(character, textLanguageAt(node, utf16Start))
    if (script) scripts.set(script, [...(scripts.get(script) ?? []), character])
  }
  return scripts
}
