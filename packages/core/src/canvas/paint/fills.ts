import type { Canvas, Shader } from 'canvaskit-wasm'

import {
  drawsImage,
  patternSource,
  patternTileCopies,
  patternTileLayout,
  type Fill,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'
import { resolvePaintColor, resolveStopColor } from '#core/canvas/renderer/colors'
import { drawShape, fillShape, withShape } from '#core/canvas/shape'
import { renderText } from '#core/canvas/text/draw'
import { BLACK } from '#core/constants'

import { skiaBlend } from './blend'
import type { Coat } from './brushes'
import { drawsGradient } from './gradient'

/** The layers whose patterns are being drawn: a pattern never tiles itself. */
type PatternTrail = ReadonlySet<string>

const NO_PATTERNS: PatternTrail = new Set()

/** Paints without a renderer of their own here draw their plain color. */
function drawsColor({ type }: Fill): boolean {
  return type === 'SOLID' || type === 'PATTERN' || type === 'NOISE' || type === 'CUSTOM'
}

/** What a fill draws with, or null when it draws nothing, such as an image that is missing. */
function fillCoat(
  r: SkiaRenderer,
  fill: Fill,
  index: number,
  node: SceneNode,
  graph: SceneGraph,
  trail: PatternTrail
): Coat | null {
  let shader: Shader | null = null
  if (drawsGradient(fill)) {
    shader = r.gradients.shader(fill, node, (color, stop) =>
      resolveStopColor('fills', color, stop, node, graph)
    )
  } else if (drawsImage(fill)) {
    shader = r.images.shader(fill, node, graph.images)
  } else if (fill.type === 'PATTERN') {
    shader = patternShader(r, fill, node, graph, trail)
  }
  if (shader) return { color: BLACK, shader }
  if (!drawsColor(fill)) return null
  return { color: resolvePaintColor('fills', fill.color, index, node, graph), shader }
}

/**
 * Loads the fill brush with each visible fill in turn, bottom first, for `draw` to use. Fills a
 * path brings itself are not `bound`: the layer's variables name the layer's own fills.
 */
export function paintFills(
  r: SkiaRenderer,
  fills: readonly Fill[],
  node: SceneNode,
  graph: SceneGraph,
  draw: (fill: Fill) => void,
  { bound = true, trail = NO_PATTERNS }: { bound?: boolean; trail?: PatternTrail } = {}
): void {
  for (const [index, fill] of fills.entries()) {
    if (!fill.visible) continue
    const coat = fillCoat(r, fill, bound ? index : -1, node, graph, trail)
    if (!coat) continue
    r.brushes.load(coat, fill.opacity, skiaBlend(r.ck, fill.blendMode))
    try {
      draw(fill)
    } finally {
      r.brushes.empty()
    }
  }
}

/** Fills a vector path by path when some of its paths have fills of their own. */
function paintPathFills(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  trail: PatternTrail
): boolean {
  if (node.type !== 'VECTOR' || !node.fillGeometry.some(({ fills }) => fills?.length)) return false
  const paths = r.paths.fillGeometry(node) ?? []
  for (const [index, { fills }] of node.fillGeometry.entries()) {
    const own = fills?.length ? fills : null
    const draw = () => canvas.drawPath(paths[index], r.brushes.fill)
    paintFills(r, own ?? node.fills, node, graph, draw, { bound: !own, trail })
  }
  return true
}

/** Draws every fill of a layer, or its text in them. */
export function drawFills(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  trail: PatternTrail = NO_PATTERNS
): void {
  if (paintPathFills(r, canvas, node, graph, trail)) return
  const paint = (draw: (fill: Fill) => void) =>
    paintFills(r, node.fills, node, graph, draw, { trail })
  if (node.type === 'TEXT') {
    paint((fill) => renderText(r, canvas, node, fill))
    return
  }
  if (!node.fills.some(({ visible }) => visible)) return
  withShape(fillShape(r.ck, r.paths, node), (shape) =>
    paint(() => drawShape(canvas, shape, r.brushes.fill))
  )
}

/** Tiles another layer's own look, without its children or strokes. */
function patternShader(
  r: SkiaRenderer,
  fill: Fill,
  node: SceneNode,
  graph: SceneGraph,
  trail: PatternTrail
): Shader | null {
  const source = patternSource(graph, node, fill)
  if (!source || trail.has(source.id)) return null
  const { ck } = r
  const layout = patternTileLayout(source, fill)
  const { x, y, width, height } = layout.rect
  const recorder = new ck.PictureRecorder()
  const canvas = recorder.beginRecording(ck.LTRBRect(0, 0, width, height))
  for (const copy of patternTileCopies(source, layout)) {
    canvas.save()
    canvas.translate(copy.x, copy.y)
    canvas.scale(layout.scale, layout.scale)
    drawFills(r, canvas, source, graph, new Set([...trail, source.id]))
    canvas.restore()
  }
  const picture = recorder.finishRecordingAsPicture()
  recorder.delete()
  const { Repeat } = ck.TileMode
  const tile = ck.LTRBRect(x, y, x + width, y + height)
  const shader = picture.makeShader(Repeat, Repeat, ck.FilterMode.Linear, undefined, tile)
  picture.delete()
  return shader
}
