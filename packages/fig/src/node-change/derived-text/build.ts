import { uniqBy } from 'es-toolkit/array'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { normalizeFontFamily, weightToStyle } from '@kalka/scene-graph'
import type { CharacterStyleOverride, DerivedTextGlyph, SceneNode } from '@kalka/scene-graph'

import { bytesToHex } from '../bytes'
import { weightToFigmaStyle } from '../font/style'
import { bakeGlyphScale, encodePathCommandsBlob, type OutlineCommand } from '../path/commands'

type FigmaTextLayout = NonNullable<NodeChange['derivedTextData']>
type Baseline = NonNullable<FigmaTextLayout['baselines']>[number]
type GlyphRecord = NonNullable<FigmaTextLayout['glyphs']>[number]

/**
 * One shaped glyph in node space: `x`/`y` sit on its baseline, and `commands` are its outline in
 * pixels at `fontSize`, or `null` when the shaper could not tell which font drew it.
 */
export interface ShapedTextGlyph
  extends
    Pick<DerivedTextGlyph, 'x' | 'y' | 'fontSize'>,
    Required<Pick<DerivedTextGlyph, 'firstCharacter' | 'advance'>> {
  commands: OutlineCommand[] | null
}

/** Text laid out at the node's width, as the renderer draws it. */
export interface ShapedText {
  glyphs: ShapedTextGlyph[]
  baselines: Baseline[]
  /** One entry per UTF-16 character: its x offset from the start of its line. */
  logicalIndexToCharacterOffsetMap: number[]
}

/** What writing one text shares with the rest of the file. */
export interface DerivedTextBuildContext {
  /** The digests of the fonts at hand, by family and style. */
  digestMap: Map<string, Uint8Array>
  blobs: Uint8Array[]
  /** Where each glyph outline already is in `blobs`, by its bytes in hexadecimal. */
  glyphBlobMap: Map<string, number>
  shapeText(node: SceneNode): ShapedText | null
}

type FigmaTextLines = Pick<ShapedText, 'baselines' | 'logicalIndexToCharacterOffsetMap'> & {
  glyphs: GlyphRecord[]
}

/** A glyph a node keeps, with the character it draws. */
interface KeptGlyph extends DerivedTextGlyph {
  firstCharacter: number
}

/** The index of a glyph's outline among the file's blobs, which each hold a shape once. */
function outlineIndex({ blobs, glyphBlobMap }: DerivedTextBuildContext, outline: Uint8Array) {
  const shape = bytesToHex(outline)
  let index = glyphBlobMap.get(shape)
  if (index === undefined) {
    index = blobs.length
    blobs.push(outline)
    glyphBlobMap.set(shape, index)
  }
  return index
}

/** The fonts of the text and its styled ranges, each once, in the order they come. */
function fontsOf(node: SceneNode, digests: ReadonlyMap<string, Uint8Array>) {
  const styles: CharacterStyleOverride[] = [{}, ...node.styleRuns.map((run) => run.style)]
  const fonts = styles.map((style) => {
    const family = normalizeFontFamily(style.fontFamily ?? node.fontFamily)
    const weight = style.fontWeight ?? node.fontWeight
    const italic = style.italic ?? node.italic
    return { name: `${family}|${weightToStyle(weight, italic)}`, family, weight, italic }
  })
  return uniqBy(fonts, (font) => font.name).map(
    ({ name, family, weight, italic }): NonNullable<FigmaTextLayout['fontMetaData']>[number] => ({
      key: { family, style: weightToFigmaStyle(weight, italic), postscript: '' },
      fontLineHeight: 1.2,
      fontDigest: digests.get(name),
      fontStyle: italic ? 'ITALIC' : 'NORMAL',
      fontWeight: weight
    })
  )
}

function shapedLines(shaped: ShapedText, context: DerivedTextBuildContext): FigmaTextLines {
  const glyphs = shaped.glyphs.map(({ x, y, fontSize, firstCharacter, advance, commands }) => {
    // Figma draws a space as an outline that only closes itself.
    const outline = commands?.length ? commands : [{ type: 'Z' }]
    return {
      commandsBlob: commands
        ? outlineIndex(context, encodePathCommandsBlob(outline, fontSize))
        : undefined,
      position: { x, y },
      fontSize,
      firstCharacter,
      advance: fontSize > 0 ? advance / fontSize : 0,
      rotation: 0
    }
  })
  return { ...shaped, glyphs }
}

const turnOf = (glyph: DerivedTextGlyph) => glyph.rotation ?? 0

/** Whether a glyph is followed on its line, so its advance shows as the distance between them. */
function continuesTo(glyph: KeptGlyph, next: KeptGlyph | undefined): next is KeptGlyph {
  return next?.y === glyph.y && turnOf(next) === turnOf(glyph)
}

/** A kept glyph's advance in ems, or 0 where neither it nor the glyph after it tells. */
function keptAdvance(glyph: KeptGlyph, next: KeptGlyph | undefined): number {
  const { advance, scaleX = 1, fontSize } = glyph
  if (fontSize <= 0) return 0
  if (advance !== undefined) return (advance * scaleX) / fontSize
  return continuesTo(glyph, next) ? Math.max(next.x - glyph.x, 0) / fontSize : 0
}

/**
 * The baselines glyphs stand on, top to bottom, with the glyphs of each. Text along a path has
 * no lines, but the format wants a baseline: all its glyphs share one.
 */
function standingLines(glyphs: KeptGlyph[]): KeptGlyph[][] {
  if (glyphs.some((glyph) => turnOf(glyph) !== 0)) return [glyphs]
  const lineAt = new Map<number, KeptGlyph[]>()
  for (const glyph of glyphs) {
    const line = lineAt.get(glyph.y)
    if (line) line.push(glyph)
    else lineAt.set(glyph.y, [glyph])
  }
  return [...lineAt.values()].sort(([above], [below]) => above.y - below.y)
}

/** The layout of glyphs a node keeps: Figma's own, or those Kalka placed along a path. */
function keptLines(node: SceneNode, context: DerivedTextBuildContext): FigmaTextLines {
  const kept = (node.derivedTextGlyphs ?? []).map((glyph, index): KeptGlyph => ({
    ...glyph,
    firstCharacter: glyph.firstCharacter ?? index
  }))
  const lineHeight = node.lineHeight ?? Math.ceil(node.fontSize * 1.2)
  const lineAscent = Math.max(lineHeight - node.fontSize * 0.2, 0)
  const offsets = Array.from({ length: node.text.length }, () => 0)
  const lines = standingLines(kept)
  const baselines = lines.map((line, index) => {
    const left = Math.min(...line.map((glyph) => glyph.x))
    for (const { firstCharacter, x } of line)
      if (firstCharacter < offsets.length) offsets[firstCharacter] = x - left
    const following = lines.at(index + 1)
    return {
      firstCharacter: line[0].firstCharacter,
      endCharacter: following ? following[0].firstCharacter : node.text.length,
      position: { x: left, y: line[0].y },
      width: node.width,
      lineY: index * lineHeight,
      lineHeight,
      lineAscent
    }
  })
  const glyphs = kept.map((glyph, index) => {
    const { commandsBlob, scaleX = 1, scaleY = 1, x, y, fontSize, firstCharacter } = glyph
    const rotation = turnOf(glyph)
    return {
      commandsBlob: outlineIndex(context, bakeGlyphScale(commandsBlob, scaleX, scaleY, rotation)),
      position: { x, y },
      fontSize,
      firstCharacter,
      advance: keptAdvance(glyph, kept[index + 1]),
      // In radians: without it, text around a circle comes back as a flat line.
      rotation
    }
  })
  return { glyphs, baselines, logicalIndexToCharacterOffsetMap: offsets }
}

/** Shaping only spares readers from doing it: the text is written even when it fails. */
function shape(node: SceneNode, context: DerivedTextBuildContext): ShapedText | null {
  if (node.textPathData) return null
  try {
    return context.shapeText(node)
  } catch (error) {
    console.warn(`Writing "${node.name}" without glyphs; text shaping failed:`, error)
    return null
  }
}

/**
 * The glyphs of a text and the lines they sit on. A text keeps those it has, which come from Figma
 * or were placed along a path, and any other is shaped at its width. When that fails there are
 * none, so that readers lay the text out themselves instead of drawing a guess.
 */
function textLines(node: SceneNode, context: DerivedTextBuildContext): FigmaTextLines {
  if (node.derivedTextGlyphs?.length) return keptLines(node, context)
  const shaped = shape(node, context)
  if (shaped) return shapedLines(shaped, context)
  return { glyphs: [], baselines: [], logicalIndexToCharacterOffsetMap: [] }
}

const NOT_TRUNCATED = { truncationStartIndex: -1, truncatedHeight: -1 }

/** The `derivedTextData` a text node is written with. */
export function buildNodeDerivedTextData(
  node: SceneNode,
  context: DerivedTextBuildContext
): NodeChange['derivedTextData'] {
  return {
    ...textLines(node, context),
    fontMetaData: fontsOf(node, context.digestMap),
    layoutSize: { x: node.width, y: node.height },
    derivedLines: [{ directionality: 'LTR' }],
    ...NOT_TRUNCATED
  }
}
