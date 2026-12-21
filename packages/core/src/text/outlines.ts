import { layoutWithLines, prepareWithSegments } from '@chenglou/pretext'

import type { OutlineCommand } from '@kalka/fig/node-change'
import { DEFAULT_INTER_VERSION } from '@kalka/scene-graph'
import type { InterVersion, SceneNode } from '@kalka/scene-graph'

import { fontManager, weightToStyle } from './fonts'
import { withFontFamilyKeys } from './inter'
import { fontGlyphCoverageSync, getGlyphOutlineMetricsSync } from './opentype'

interface UnsupportedText {
  supported: false
  reason: 'not-text' | 'empty-text' | 'missing-font' | 'missing-glyph' | 'complex-script'
}

export type TextOutlineSupport = { supported: true } | UnsupportedText

export interface TextOutlineLayout {
  glyphs: Array<{ commands: OutlineCommand[]; x: number; y: number }>
  width: number
  height: number
}

/** Scripts whose letters join, stack or reorder, which outlines set side by side would not. */
const COMPLEX_SCRIPT = /[\u0590-\u08ff\u0900-\u0dff\ufb1d-\ufdff\ufe70-\ufeff]/

/** What decides a letter's outline and the room it takes. */
interface LetterFont {
  family: string
  style: string
  size: number
  spacing: number
}

interface Line {
  text: string
  /** Where the line starts in the layer's text. */
  start: number
}

/** The font the character at `index` asks for. */
function namedFont(node: SceneNode, index: number): LetterFont {
  const run = node.styleRuns.find(({ start, length }) => index >= start && index < start + length)
  const own = run?.style ?? {}
  return {
    family: own.fontFamily ?? node.fontFamily,
    style: weightToStyle(own.fontWeight ?? node.fontWeight, own.italic ?? node.italic),
    size: own.fontSize ?? node.fontSize,
    spacing: own.letterSpacing ?? node.letterSpacing
  }
}

/** `font`, or the first fallback that draws `character` when it does not; null when none does. */
function fontDrawing(font: LetterFont, character: string): LetterFont | null {
  const draws = (family: string) => fontGlyphCoverageSync(family, font.style, character) === 'has'
  if (draws(font.family)) return font
  const fallback = [
    ...fontManager.getCJKFallbackFamilies(),
    ...fontManager.getArabicFallbackFamilies(),
    ...fontManager.getSymbolFallbackFamilies()
  ].find(draws)
  return fallback === undefined ? null : { ...font, family: fallback }
}

function sameFont(a: LetterFont, b: LetterFont): boolean {
  return (
    a.family === b.family && a.style === b.style && a.size === b.size && a.spacing === b.spacing
  )
}

function unsupported(node: SceneNode): UnsupportedText | null {
  const because = (reason: UnsupportedText['reason']): UnsupportedText => ({
    supported: false,
    reason
  })
  if (node.type !== 'TEXT') return because('not-text')
  if (!node.text) return because('empty-text')
  if (COMPLEX_SCRIPT.test(node.text)) return because('complex-script')
  // By UTF-16 unit: a character of two units has no glyph for either, and is not supported.
  const units = node.text.split('')
  const fonts = units.map((_, index) => namedFont(node, index))
  if (!fonts.every(({ family, style }) => fontManager.loadedData(family, style))) {
    return because('missing-font')
  }
  return units.every((unit, index) => unit === '\n' || fontDrawing(fonts[index], unit))
    ? null
    : because('missing-glyph')
}

/** Whether the text can become outlines, drawn with its document's Inter (`interVersion`). */
export function getTextOutlineSupport(
  node: SceneNode,
  interVersion: InterVersion = DEFAULT_INTER_VERSION
): TextOutlineSupport {
  return unsupported(withFontFamilyKeys(node, interVersion)) ?? { supported: true }
}

/** The lines the text's own line breaks make. */
function hardLines(text: string): Line[] {
  let start = 0
  return text.split('\n').map((line) => {
    const own = { text: line, start }
    start += line.length + 1
    return own
  })
}

/** A line of mixed styles wrapped letter by letter, after a space when it has one. */
function wrapLetters(node: SceneNode, line: Line): Line[] {
  if (node.width <= 0) return [line]
  const lines: Line[] = []
  let start = 0
  let afterSpace = 0
  let width = 0
  const cut = (end?: number) =>
    lines.push({ text: line.text.slice(start, end), start: line.start + start })
  for (let index = 0; index < line.text.length;) {
    const character = line.text[index]
    const font = fontDrawing(namedFont(node, line.start + index), character)
    if (font) width += placeLetters(font, character)?.width ?? 0
    if (/\s/.test(character)) afterSpace = index + 1
    if (width <= node.width || index === start) {
      index++
      continue
    }
    const end = afterSpace > start ? afterSpace : index
    cut(end)
    start = end
    index = end
    width = 0
  }
  cut()
  return lines
}

function wrapWords(node: SceneNode, line: Line, height: number): Line[] {
  if (!line.text) return [line]
  try {
    const prepared = prepareWithSegments(line.text, `${node.fontSize}px ${node.fontFamily}`)
    let { start } = line
    return layoutWithLines(prepared, node.width, height).lines.map(({ text }) => {
      const own = { text, start }
      start += text.length
      return own
    })
  } catch {
    // There is no canvas to measure words with outside a browser.
    return [line]
  }
}

function layoutLines(node: SceneNode, height: number): Line[] {
  const lines = hardLines(node.text)
  if (node.textAutoResize === 'WIDTH_AND_HEIGHT') return lines
  return lines.flatMap((line) =>
    node.styleRuns.length > 0 ? wrapLetters(node, line) : wrapWords(node, line, height)
  )
}

interface PlacedLetters {
  glyphs: Array<{ commands: OutlineCommand[]; x: number }>
  /** Where the letters end, from the start of the line. */
  width: number
}

/** Letters of one font set from `x` on, or null when the font cannot give their outlines. */
function placeLetters(font: LetterFont, letters: string, x = 0): PlacedLetters | null {
  const metrics = getGlyphOutlineMetricsSync(font.family, font.style, letters, font.size)
  if (!metrics) return null
  let pen = x
  const glyphs = metrics.map(({ commands, advance }) => {
    const glyph = { commands, x: pen }
    pen += advance + font.spacing
    return glyph
  })
  return { glyphs, width: pen }
}

/** A line's glyphs from its start, each stretch of one font shaped as a whole. */
function placeLine(node: SceneNode, line: Line): PlacedLetters | null {
  const glyphs: PlacedLetters['glyphs'] = []
  let width = 0
  for (let index = 0; index < line.text.length;) {
    const font = fontDrawing(namedFont(node, line.start + index), line.text[index])
    if (!font) return null
    let end = index + 1
    for (; end < line.text.length; end++) {
      const next = fontDrawing(namedFont(node, line.start + end), line.text[end])
      if (!next || !sameFont(font, next)) break
    }
    const placed = placeLetters(font, line.text.slice(index, end), width)
    if (!placed) return null
    glyphs.push(...placed.glyphs)
    width = placed.width
    index = end
  }
  return { glyphs, width }
}

/** How far an alignment pushes content into the room it leaves. */
function alignedOffset(
  align: SceneNode['textAlignHorizontal'] | SceneNode['textAlignVertical'],
  room: number
): number {
  if (align === 'CENTER') return Math.max(0, room / 2)
  return align === 'RIGHT' || align === 'BOTTOM' ? Math.max(0, room) : 0
}

/** A layer's text as outlines placed in its box, or null when its fonts cannot give them. */
export function textNodeToOutlineLayout(
  textNode: SceneNode,
  interVersion: InterVersion = DEFAULT_INTER_VERSION
): TextOutlineLayout | null {
  const node = withFontFamilyKeys(textNode, interVersion)
  if (unsupported(node)) return null

  const lineHeight = node.lineHeight ?? Math.ceil(node.fontSize * 1.2)
  const lines = layoutLines(node, lineHeight)
  const height = lines.length * lineHeight
  const top = alignedOffset(node.textAlignVertical, node.height - height)
  const layout: TextOutlineLayout = { glyphs: [], width: 0, height }
  for (const [index, line] of lines.entries()) {
    const placed = placeLine(node, line)
    if (!placed) return null
    const y = top + index * lineHeight + lineHeight
    const left = alignedOffset(node.textAlignHorizontal, node.width - placed.width)
    for (const { commands, x } of placed.glyphs) layout.glyphs.push({ commands, x: x + left, y })
    layout.width = Math.max(layout.width, placed.width)
  }
  return layout
}
