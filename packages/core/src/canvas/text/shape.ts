import type { CanvasKit, Paragraph, TypefaceFontProvider } from 'canvaskit-wasm'

import {
  EMPTY_EXPORT_RUNTIME,
  type FigNodeChangeExportRuntime,
  type ShapedText,
  type ShapedTextGlyph
} from '@kalka/fig/node-change'
import { DEFAULT_INTER_VERSION } from '@kalka/scene-graph'
import type { InterVersion, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { getCanvasKit } from '#core/canvaskit'
import { transformTextCase } from '#core/text/case'
import { fontManager, weightToStyle } from '#core/text/fonts'
import { fontFamilyKey } from '#core/text/inter'
import { glyphOutlineSourceSync, type GlyphOutlineSource } from '#core/text/opentype'

import { buildParagraph, textVerticalOffset } from './paragraph'

type ShapedRun = ReturnType<Paragraph['getShapedLines']>[number]['runs'][number]

/**
 * The font a run was shaped with, when it can be told. CanvasKit does not say: the run's glyph
 * IDs are only known to belong to the font its style names when that font covers every character
 * of the run, which leaves the paragraph no reason to use another.
 */
function runFont(
  node: SceneNode,
  text: string,
  { glyphs, offsets, fakeBold, fakeItalic }: ShapedRun,
  interVersion: InterVersion
): GlyphOutlineSource | null {
  if (fakeBold || fakeItalic || glyphs.length === 0) return null
  // Offsets run backwards in text that reads leftwards.
  const start = offsets.reduce((least, offset) => Math.min(least, offset))
  const end = offsets.reduce((most, offset) => Math.max(most, offset))
  const own = node.styleRuns.find((run) => start >= run.start && start < run.start + run.length)
  const { fontFamily, fontWeight, italic } = own?.style ?? node
  const font = glyphOutlineSourceSync(
    fontFamilyKey(fontFamily ?? node.fontFamily, interVersion),
    weightToStyle(fontWeight ?? node.fontWeight, italic ?? node.italic)
  )
  return font?.covers(text.slice(start, end).replace(/\s/g, '')) ? font : null
}

const isDecorated = (decoration: SceneNode['textDecoration'] | undefined) =>
  decoration !== undefined && decoration !== 'NONE'

function hasDecoration({ textDecoration, styleRuns }: SceneNode): boolean {
  return (
    isDecorated(textDecoration) || styleRuns.some((run) => isDecorated(run.style.textDecoration))
  )
}

/**
 * Whether saved glyphs could stand for `text`: truncation, and case changes that alter its
 * length, move glyphs off the characters they came from, and a path places text its own way.
 */
function canBeSaved(node: SceneNode, text: string): boolean {
  if (!text || node.textTruncation === 'ENDING' || node.textPathData) return false
  return text.length === node.text.length
}

/** One run's glyphs on a line whose exact baseline is `y`; run positions round theirs. */
function runGlyphs(run: ShapedRun, font: GlyphOutlineSource | null, y: number): ShapedTextGlyph[] {
  const { glyphs, offsets, positions, size } = run
  return Array.from(glyphs, (id, index) => {
    const x = positions[index * 2]
    return {
      commands: font?.outline(id, size) ?? null,
      x,
      y,
      fontSize: size,
      firstCharacter: offsets[index],
      advance: positions[index * 2 + 2] - x
    }
  })
}

/** How far into its line each character starts; one inside a cluster takes its glyph's place. */
function characterOffsets(
  count: number,
  lines: readonly { left: number; glyphs: readonly ShapedTextGlyph[] }[]
): number[] {
  const starts = new Map<number, number>()
  for (const { left, glyphs } of lines) {
    for (const { firstCharacter, x } of glyphs)
      if (!starts.has(firstCharacter)) starts.set(firstCharacter, x - left)
  }
  let latest = 0
  return Array.from({ length: count }, (_, index) => (latest = starts.get(index) ?? latest))
}

/**
 * Lay a text node out as the renderer draws it and pair each shaped glyph with the outline of
 * the glyph ID CanvasKit chose, so ligatures and contextual forms keep their shapes. When a run's
 * font is missing, variable, or a fallback, or the glyphs could not draw the text's decorations,
 * no glyph gets an outline: the layout still stands, and readers draw the text themselves.
 * Returns `null` for text saved glyphs cannot represent at all.
 */
export function shapeText(
  ck: CanvasKit,
  fontProvider: TypefaceFontProvider,
  node: SceneNode,
  interVersion: InterVersion = DEFAULT_INTER_VERSION
): ShapedText | null {
  const text = transformTextCase(node.text, node.textCase)
  if (!canBeSaved(node, text)) return null
  const fonts = { ck, fontProvider, interVersion }
  const paragraph = buildParagraph(fonts, node, undefined, { halfLeading: true })
  try {
    const shaped = paragraph.getShapedLines()
    const metrics = paragraph.getLineMetrics()
    if (shaped.length === 0 || shaped.length !== metrics.length) return null

    const top = textVerticalOffset(node, paragraph.getHeight())
    const lines = metrics.map(({ left, baseline }, index) => ({
      left,
      glyphs: shaped[index].runs.flatMap((run) =>
        runGlyphs(run, runFont(node, text, run, interVersion), baseline + top)
      )
    }))
    const glyphs = lines.flatMap((line) => line.glyphs)
    // Outlines from some runs only would draw the text with characters missing, and saved
    // glyphs draw decorations on one baseline.
    const outlined =
      glyphs.every(({ commands }) => commands) && (lines.length === 1 || !hasDecoration(node))
    return {
      glyphs: outlined ? glyphs : glyphs.map((glyph) => ({ ...glyph, commands: null })),
      baselines: metrics.map((line) => ({
        firstCharacter: line.startIndex,
        endCharacter: Math.min(line.endIncludingNewline, text.length),
        position: { x: line.left, y: line.baseline + top },
        width: line.width,
        lineY: line.baseline - line.ascent + top,
        lineHeight: line.height,
        lineAscent: line.ascent
      })),
      logicalIndexToCharacterOffsetMap: characterOffsets(text.length, lines)
    }
  } finally {
    paragraph.delete()
  }
}

function needsShaping(graph: SceneGraph): boolean {
  for (const node of graph.getAllNodes()) {
    if (node.type === 'TEXT' && node.text && !node.derivedTextGlyphs?.length) return true
  }
  return false
}

/**
 * Run a `.fig` or Figma clipboard write with text shaping. Unless the attached font provider
 * belongs to this CanvasKit, the loaded fonts are registered in one that lives for this write only.
 */
export async function withFigExportRuntime<T>(
  graph: SceneGraph,
  ck: CanvasKit | undefined,
  write: (runtime: FigNodeChangeExportRuntime) => Promise<T>
): Promise<T> {
  if (!needsShaping(graph)) return write(EMPTY_EXPORT_RUNTIME)
  const canvasKit = ck ?? (await getCanvasKit())
  const reusable = fontManager.providerFor(canvasKit)
  const provider = reusable ?? canvasKit.TypefaceFontProvider.Make()
  if (!reusable) fontManager.attachProvider(canvasKit, provider)
  try {
    return await write({
      shapeText: (node) => shapeText(canvasKit, provider, node, graph.interVersion)
    })
  } finally {
    if (!reusable) {
      fontManager.detachProvider(provider)
      provider.delete()
    }
  }
}
