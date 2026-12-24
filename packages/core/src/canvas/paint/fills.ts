import type { Shader } from 'canvaskit-wasm'

import {
  drawsImage,
  patternSource,
  patternTileCopies,
  patternTileLayout,
  type Fill,
  type SceneNode
} from '@kalka/scene-graph'

import type { Drawing, Studio } from '#core/canvas/drawing'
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
  studio: Studio,
  node: SceneNode,
  fill: Fill,
  index: number,
  trail: PatternTrail
): Coat | null {
  const { r, graph } = studio
  let shader: Shader | null = null
  if (drawsGradient(fill)) {
    shader = r.gradients.shader(fill, node, (color, stop) =>
      resolveStopColor('fills', color, stop, node, graph)
    )
  } else if (drawsImage(fill)) {
    shader = r.images.shader(fill, node, graph.images)
  } else if (fill.type === 'PATTERN') {
    shader = patternShader(studio, node, fill, trail)
  }
  if (shader) return { color: BLACK, shader }
  if (!drawsColor(fill)) return null
  return { color: resolvePaintColor('fills', fill.color, index, node, graph), shader }
}

interface FillOptions {
  /** What to paint in place of the layer's fills. */
  fills?: readonly Fill[]
  /** False for fills a path brings itself: the layer's variables name the layer's own fills. */
  bound?: boolean
  trail?: PatternTrail
}

/** Loads the fill brush with each visible fill in turn, bottom first, for `draw` to use. */
export function paintFills(
  studio: Studio,
  node: SceneNode,
  draw: (fill: Fill) => void,
  { fills = node.fills, bound = true, trail = NO_PATTERNS }: FillOptions = {}
): void {
  const { brushes, ck } = studio.r
  for (const [index, fill] of fills.entries()) {
    if (!fill.visible) continue
    const coat = fillCoat(studio, node, fill, bound ? index : -1, trail)
    if (!coat) continue
    brushes.load(coat, fill.opacity, skiaBlend(ck, fill.blendMode))
    try {
      draw(fill)
    } finally {
      brushes.empty()
    }
  }
}

/** Fills a vector path by path when some of its paths have fills of their own. */
function paintPathFills(on: Drawing, node: SceneNode, trail: PatternTrail): boolean {
  if (node.type !== 'VECTOR' || !node.fillGeometry.some(({ fills }) => fills?.length)) return false
  const { r, canvas } = on
  const paths = r.paths.fillGeometry(node) ?? []
  for (const [index, { fills }] of node.fillGeometry.entries()) {
    const bound = !fills?.length
    const draw = () => canvas.drawPath(paths[index], r.brushes.fill)
    paintFills(on, node, draw, { fills: bound ? node.fills : fills, bound, trail })
  }
  return true
}

/** Draws every fill of a layer, or its text in them. */
export function drawFills(on: Drawing, node: SceneNode, trail = NO_PATTERNS): void {
  if (paintPathFills(on, node, trail)) return
  const { r, canvas } = on
  const paint = (draw: (fill: Fill) => void) => paintFills(on, node, draw, { trail })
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
  { r, graph }: Studio,
  node: SceneNode,
  fill: Fill,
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
    drawFills({ r, graph, canvas }, source, new Set([...trail, source.id]))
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
