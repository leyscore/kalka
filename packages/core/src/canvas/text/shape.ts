import type { CanvasKit, LineMetrics, Paragraph, TypefaceFontProvider } from 'canvaskit-wasm'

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
  const font = glyphOutlineSourceSync({
    family: fontFamilyKey(fontFamily ?? node.fontFamily, interVersion),
    style: weightToStyle(fontWeight ?? node.fontWeight, italic ?? node.italic)
  })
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
 * Whether glyphs from a file can be drawn for `text`. They cannot once the text is truncated or set
 * on a path, nor when its case adds or removes characters.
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

/** Where a line stands, as Figma saves it, in a text whose first line starts `top` down. */
function savedBaseline(
  { startIndex, endIncludingNewline, left, width, height, ascent, baseline }: LineMetrics,
  top: number,
  textLength: number
): ShapedText['baselines'][number] {
  const y = baseline + top
  return {
    position: { x: left, y },
    width,
    lineY: baseline - ascent + top,
    lineHeight: height,
    lineAscent: ascent,
    firstCharacter: startIndex,
    endCharacter: Math.min(endIncludingNewline, textLength)
  }
}

/**
 * The glyphs a layer's text is drawn with, as a `.fig` file saves them: where each one is, and the
 * outline of the very glyph the font put there, ligatures included. A glyph whose font cannot be
 * told or read takes the outlines from all of them, or the text would show with holes;
 * whoever opens the file then draws the text itself, on the same lines. Null when saved glyphs cannot stand for it.
 */
function shapeText(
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
    // A decoration under saved glyphs is one line, on one baseline.
    const drawable = lines.length === 1 || !hasDecoration(node)
    if (!drawable || glyphs.some(({ commands }) => !commands))
      for (const glyph of glyphs) glyph.commands = null
    return {
      glyphs,
      baselines: metrics.map((line) => savedBaseline(line, top, text.length)),
      logicalIndexToCharacterOffsetMap: characterOffsets(text.length, lines)
    }
  } finally {
    paragraph.delete()
  }
}

const SHAPED_FIELDS = ['text', 'derivedTextGlyphs'] as const

/** Whether a text has no saved glyphs yet, which a file written now would lack. */
function hasUnshapedText(graph: SceneGraph): boolean {
  const ids = graph.idsOfType([...graph.nodeIds()], 'TEXT')
  for (const { text, derivedTextGlyphs } of graph.readNodeFields(ids, SHAPED_FIELDS))
    if (text !== '' && !derivedTextGlyphs?.length) return true
  return false
}

/**
 * Lends `use` the loaded fonts as `ck` takes them: a renderer's, or a set made for this once. They
 * are asked for at each text, as a renderer can close before a long write ends.
 */
async function withFontsOf<T>(
  ck: CanvasKit,
  use: (fonts: () => TypefaceFontProvider) => Promise<T>
): Promise<T> {
  const made: TypefaceFontProvider[] = []
  function fonts(): TypefaceFontProvider {
    const attached = fontManager.providerFor(ck)
    if (attached) return attached
    const own = ck.TypefaceFontProvider.Make()
    fontManager.attachProvider(ck, own)
    made.push(own)
    return own
  }
  try {
    return await use(fonts)
  } finally {
    for (const own of made) {
      fontManager.detachProvider(own)
      own.delete()
    }
  }
}

/** Writes a `.fig` file or a Figma clipboard with what it takes to save the glyphs of its texts. */
export async function withFigExportRuntime<T>(
  graph: SceneGraph,
  ck: CanvasKit | undefined,
  write: (runtime: FigNodeChangeExportRuntime) => Promise<T>
): Promise<T> {
  if (!hasUnshapedText(graph)) return write(EMPTY_EXPORT_RUNTIME)
  const kit = ck ?? (await getCanvasKit())
  return withFontsOf(kit, (fonts) =>
    write({ shapeText: (node) => shapeText(kit, fonts(), node, graph.interVersion) })
  )
}
