import * as openType from 'opentype.js'
import type { Font, Glyph } from 'opentype.js'

import type { OutlineCommand } from '@kalka/fig/node-change'
import type { FontFamilyStyle } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { fontManager } from './fonts'

type OpenType = typeof openType

/** Node reads the package's CommonJS file, where everything is under the default export. */
const { parse } = (openType as OpenType & { default?: OpenType }).default ?? openType

/** The fonts read so far by their file, null for one opentype.js cannot read. */
const fonts = new WeakMap<ArrayBuffer, Font | null>()

function readFont(file: ArrayBuffer): Font | null {
  try {
    // A copy: glyphs are read from it on first use, when the file may have changed hands.
    return parse(file.slice(0))
  } catch {
    return null
  }
}

/** A face at the size of the text set in it. */
export interface SizedFace extends FontFamilyStyle {
  size: number
}

function loadedFont({ family, style }: FontFamilyStyle): Font | null {
  const file = fontManager.loadedData(family, style)
  if (!file) return null
  let font = fonts.get(file)
  if (font === undefined) {
    font = readFont(file)
    fonts.set(file, font)
  }
  return font
}

/**
 * Whether a font can give the outlines of its glyphs. Text on a path is laid out from them, so
 * without them it is a drawing that cannot be typed in.
 */
export function hasGlyphOutlines(face: FontFamilyStyle): boolean {
  return loadedFont(face) !== null
}

export type FontGlyphCoverage = 'has' | 'missing' | 'unknown'

/** Whether a font draws a character; unknown for one that is not loaded or cannot be read. */
export function fontGlyphCoverageSync(face: FontFamilyStyle, character: string): FontGlyphCoverage {
  const font = loadedFont(face)
  if (!font) return 'unknown'
  return font.charToGlyphIndex(character) === 0 ? 'missing' : 'has'
}

/** The glyph of each character, with none of the font's ligatures or kerning. */
function plainGlyphs(font: Font, text: string): Glyph[] {
  return Array.from(text, (character) => font.charToGlyph(character))
}

function glyphAdvance(font: Font, { advanceWidth = 0 }: Glyph, fontSize: number): number {
  return (advanceWidth * fontSize) / font.unitsPerEm
}

/** A font may come without the table that holds its line gap. */
function lineGapOf({ os2 }: { os2?: { sTypoLineGap?: number } }): number {
  return os2?.sTypoLineGap ?? 0
}

/**
 * The size of a text from its font's own metrics, for a layout with no renderer to measure it:
 * past `maxWidth`, as many lines as its length fills. Null when the font is not there.
 */
export function measureTextWithOpenType(
  text: string,
  face: SizedFace,
  { maxWidth = 0, lineHeight }: { maxWidth?: number; lineHeight?: number } = {}
): Size | null {
  const font = loadedFont(face)
  if (!font) return null
  let width = 0
  for (const glyph of plainGlyphs(font, text)) width += glyphAdvance(font, glyph, face.size)

  const fontHeight = font.ascender - font.descender + lineGapOf(font.tables)
  const height = lineHeight ?? Math.ceil(fontHeight * (face.size / font.unitsPerEm))
  return maxWidth > 0 && width > maxWidth
    ? { width: maxWidth, height: Math.ceil(Math.ceil(width / maxWidth) * height) }
    : { width: Math.ceil(width), height }
}

export interface GlyphOutlineMetrics {
  /** The outline, its origin on the baseline. */
  commands: OutlineCommand[]
  x: number
  /** How far the next glyph is, kerning included. */
  advance: number
}

/** Each glyph's place on a line, and where the line ends, with the font's default features. */
function shapeLine(font: Font, text: string, fontSize: number) {
  const placed: Array<{ glyph: Glyph; x: number }> = []
  try {
    const end = font.forEachGlyph(text, 0, 0, fontSize, undefined, (glyph, x) => {
      placed.push({ glyph, x })
    })
    return { placed, end }
  } catch {
    // opentype.js cannot apply every kind of lookup: such a font sets its glyphs side by side.
    let end = 0
    const plain = plainGlyphs(font, text).map((glyph) => {
      const x = end
      end += glyphAdvance(font, glyph, fontSize)
      return { glyph, x }
    })
    return { placed: plain, end }
  }
}

/** The outlines of a line of text, or null when its font cannot give them. */
export function getGlyphOutlineMetricsSync(
  text: string,
  face: SizedFace
): GlyphOutlineMetrics[] | null {
  const font = loadedFont(face)
  if (!font) return null
  const { placed, end } = shapeLine(font, text, face.size)
  return placed.map(({ glyph, x }, index) => ({
    commands: glyph.getPath(0, 0, face.size).commands,
    x,
    advance: (placed.at(index + 1)?.x ?? end) - x
  }))
}

/** The outlines of one font, by the glyph IDs a shaper gives. */
export interface GlyphOutlineSource {
  /** Whether the font draws every character, so that a shaper needed no other for them. */
  covers(text: string): boolean
  outline(glyphId: number, fontSize: number): OutlineCommand[] | null
}

/**
 * The outlines of a loaded font by glyph ID. Null for a variable one, since opentype.js draws
 * its default instance rather than the one a shaper used.
 */
export function glyphOutlineSourceSync(face: FontFamilyStyle): GlyphOutlineSource | null {
  const font = loadedFont(face)
  if (!font || 'fvar' in font.tables) return null
  return {
    covers: (text) => Array.from(text).every((character) => font.charToGlyphIndex(character) !== 0),
    outline: (glyphId, fontSize) =>
      glyphId < font.glyphs.length
        ? font.glyphs.get(glyphId).getPath(0, 0, fontSize).commands
        : null
  }
}
