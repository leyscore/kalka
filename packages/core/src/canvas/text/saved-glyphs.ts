import type { Canvas, CanvasKit, Path } from 'canvaskit-wasm'
import { fromUint8Array } from 'js-base64'

import type { DerivedTextGlyph, Fill, SceneNode, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import { ResourceCache } from '#core/cache/resource'
import { skiaColor } from '#core/canvas/paint/brushes'
import type { SkiaRenderer } from '#core/canvas/renderer'
import { geometryBlobToPath } from '#core/vector'

import { drawSavedDecorations } from './decorations'

const MAX_THICKENED_GLYPHS = 512

/** Glyphs grown by a stroke, by outline and by the stroke's weight for one unit of font size. */
export class ThickGlyphs {
  private readonly paths = new ResourceCache<string, Path>({
    maxEntries: MAX_THICKENED_GLYPHS,
    dispose: (path) => path.delete()
  })

  constructor(private readonly ck: CanvasKit) {}

  /**
   * Lends `use` a glyph with a stroke around it. The stroke always goes outside, as the outlines
   * files save for text on a path do, whatever its alignment says. Joins are round because a
   * letter's cusps, such as the top of an A, throw mitres far out of it.
   */
  with({ commandsBlob, fontSize }: DerivedTextGlyph, weight: number, use: (path: Path) => void) {
    const reach = weight / fontSize
    const key = `${reach.toFixed(5)} ${fromUint8Array(commandsBlob)}`
    const known = this.paths.get(key)
    if (known) {
      use(known)
      return
    }
    const { StrokeCap, StrokeJoin, Path: paths, PathOp } = this.ck
    const letter = geometryBlobToPath(this.ck, commandsBlob, 'NONZERO')
    const rim = letter.makeStroked({
      width: reach * 2,
      join: StrokeJoin.Round,
      cap: StrokeCap.Round
    })
    const thick = rim && paths.MakeFromOp(rim, letter, PathOp.Union)
    rim?.delete()
    use(thick ?? letter)
    letter.delete()
    if (thick) this.paths.set(key, thick)
  }

  clear(): void {
    this.paths.clear()
  }
}

/** Text on a path has glyphs that turn with it; other text runs along level lines. */
export function followsPath({ derivedTextGlyphs }: Pick<SceneNode, 'derivedTextGlyphs'>): boolean {
  return (
    derivedTextGlyphs?.some(({ rotation }) => rotation !== undefined && rotation !== 0) ?? false
  )
}

/**
 * Text on a path that was laid out again after a resize: the stroke outline its file saved no
 * longer fits, so its strokes are made from its glyphs.
 */
export function wasLaidOutAgain(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    node.textPathData !== null &&
    node.textPathBox !== null &&
    node.strokeGeometry.length === 0 &&
    !!node.derivedTextGlyphs?.length
  )
}

/** Figma draws text of exactly this size and weight without smoothing its edges. */
export function drawsHardEdges({ fontSize, fontWeight }: SceneNode): boolean {
  return fontSize === 20 && fontWeight === 400
}

/** Every visible glyph with the baseline it stands on: whole pixels, except along a path. */
function placedGlyphs(node: SceneNode): { glyph: DerivedTextGlyph; baseline: number }[] {
  const snaps = !followsPath(node)
  return (node.derivedTextGlyphs ?? []).map((glyph) => ({
    glyph,
    baseline: snaps ? Math.round(glyph.y) : glyph.y
  }))
}

/**
 * Runs `draw` in a glyph's own space, where an em is 1 and up is positive. A resize stretches
 * the glyph after it turned along its path, so the stretch comes before the turn here; the turn
 * is negative because the flip that follows it would mirror it.
 */
function inGlyphSpace(
  canvas: Canvas,
  { x, scaleX = 1, scaleY = 1, rotation = 0, fontSize }: DerivedTextGlyph,
  baseline: number,
  draw: () => void
): void {
  canvas.save()
  canvas.translate(x, baseline)
  canvas.scale(scaleX, scaleY)
  canvas.rotate((-rotation * 180) / Math.PI, 0, 0)
  canvas.scale(fontSize, -fontSize)
  draw()
  canvas.restore()
}

/** Draws a stroke of text that was laid out again along its path, behind its letters. */
export function strokeSavedGlyphs(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  { weight, opacity }: Stroke,
  color: Color
): void {
  if (weight <= 0) return
  const paint = new r.ck.Paint()
  paint.setAntiAlias(true)
  paint.setColor(skiaColor(r.ck, color, opacity))
  for (const { glyph, baseline } of placedGlyphs(node)) {
    if (glyph.fontSize <= 0) continue
    r.thickGlyphs.with(glyph, weight, (path) =>
      inGlyphSpace(canvas, glyph, baseline, () => canvas.drawPath(path, paint))
    )
  }
  paint.delete()
}

const paintsFlat = ({ type, blendMode = 'NORMAL' }: Fill) =>
  type === 'SOLID' && blendMode === 'NORMAL'

/** Whether each saved glyph can be told apart by run, so runs with their own colors can draw. */
function knowsRuns({ styleRuns, fills, derivedTextGlyphs }: SceneNode): boolean {
  if (styleRuns.length === 0) return true
  return (
    fills.filter(({ visible }) => visible).length === 1 &&
    !!derivedTextGlyphs?.every(({ firstCharacter }) => firstCharacter !== undefined) &&
    styleRuns.every(({ style }) => !style.fills || style.fills.every(paintsFlat))
  )
}

/** Whether the glyphs a file saved draw the text as well as the text's own fonts would. */
export function savedGlyphsStandFor(node: SceneNode, fill?: Fill): boolean {
  return (!fill || fill.type === 'SOLID') && knowsRuns(node)
}

/** The fills of the run a glyph belongs to, when it has its own. */
function runFills(node: SceneNode, { firstCharacter: at }: DerivedTextGlyph): Fill[] | undefined {
  if (at === undefined) return undefined
  const run = node.styleRuns.find(({ start, length }) => at >= start && at < start + length)
  return run?.style.fills
}

/**
 * Draws the glyph outlines a file saved with a text, which show it as it was made even without
 * its fonts; false when the text has none. Drawing goes through the fill brush.
 */
export function drawSavedGlyphs(r: SkiaRenderer, canvas: Canvas, node: SceneNode): boolean {
  const glyphs = placedGlyphs(node)
  if (glyphs.length === 0) return false
  const { fill: brush } = r.brushes
  const colorsRuns = knowsRuns(node)
  brush.setAntiAlias(!drawsHardEdges(node))
  for (const { glyph, baseline } of glyphs) {
    const letter = geometryBlobToPath(r.ck, glyph.commandsBlob, 'NONZERO')
    const fills = colorsRuns ? runFills(node, glyph) : undefined
    inGlyphSpace(canvas, glyph, baseline, () => {
      if (fills) drawInFills(r, canvas, letter, fills)
      else canvas.drawPath(letter, brush)
    })
    letter.delete()
  }
  brush.setAntiAlias(true)
  if (!followsPath(node)) {
    const last = glyphs.reduce((lowest, { baseline }) => Math.max(lowest, baseline), 0)
    drawSavedDecorations(r.ck, canvas, node, last, brush)
  }
  return true
}

function drawInFills(r: SkiaRenderer, canvas: Canvas, letter: Path, fills: readonly Fill[]): void {
  const paint = r.brushes.fill.copy()
  for (const { visible, type, color, opacity } of fills) {
    if (!visible || type !== 'SOLID') continue
    paint.setColor(skiaColor(r.ck, color, color.a * opacity))
    canvas.drawPath(letter, paint)
  }
  paint.delete()
}
