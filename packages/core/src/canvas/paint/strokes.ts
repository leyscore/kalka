import type { Paint, Path } from 'canvaskit-wasm'

import { drawsImage, type SceneNode, type Stroke } from '@kalka/scene-graph'
import {
  arrowLinesSegments,
  collectArrowEndpoints,
  equilateralArrowPoints,
  lineArrowEndpoints,
  type ArrowEndpoint
} from '@kalka/scene-graph/arrow-caps'
import { nodeHasSmoothCorners } from '@kalka/scene-graph/geometry'
import type { Color } from '@kalka/scene-graph/primitives'

import type { Drawing, Studio } from '#core/canvas/drawing'
import type { SkiaRenderer } from '#core/canvas/renderer'
import { resolvePaintColor, resolveStopColor } from '#core/canvas/renderer/colors'
import {
  bodyPath,
  boxShape,
  clipToShape,
  drawShape,
  roundedBox,
  strokedShape,
  withShape,
  type Shape
} from '#core/canvas/shape'
import { vectorNetworkToCenterlinePath } from '#core/vector'
import { strokeOutlinePolygons } from '#core/vector/stroke-outline'

import { skiaColor } from './brushes'
import { drawsGradient } from './gradient'

/** A stroke being drawn: its paint, the color it resolved to, and where it is. */
export interface Stroking extends Drawing {
  node: SceneNode
  stroke: Stroke
  color: Color
}

interface PenStyle {
  color: Color
  opacity: number
  width: number
  cap?: string
  join?: string
  miter?: number
  dash?: readonly number[]
  phase?: number
}

const SKIA_MITER_LIMIT = 4

/** Dashes and gaps as Skia wants them, in pairs: an odd pattern, as Figma allows, runs twice. */
export function evenDashes(dash: readonly number[] = []): number[] {
  return dash.length % 2 === 0 ? [...dash] : [...dash, ...dash]
}

function strokeCap(r: SkiaRenderer, cap: string | undefined) {
  const { Butt, Round, Square } = r.ck.StrokeCap
  if (cap === 'ROUND') return Round
  return cap === 'SQUARE' ? Square : Butt
}

function strokeJoin(r: SkiaRenderer, join: string | undefined) {
  const { Bevel, Miter, Round } = r.ck.StrokeJoin
  if (join === 'ROUND') return Round
  return join === 'BEVEL' ? Bevel : Miter
}

/** Sets the whole stroke brush but its shader, so no stroke draws with what an earlier one left. */
export function setPen(r: SkiaRenderer, style: PenStyle): Paint {
  const pen = r.brushes.stroke
  pen.setColor(skiaColor(r.ck, style.color, style.opacity))
  pen.setStrokeWidth(style.width)
  pen.setStrokeCap(strokeCap(r, style.cap))
  pen.setStrokeJoin(strokeJoin(r, style.join))
  pen.setStrokeMiter(style.miter ?? SKIA_MITER_LIMIT)
  const dash = evenDashes(style.dash)
  const effect = dash.length > 0 ? r.ck.PathEffect.MakeDash(dash, style.phase ?? 0) : null
  pen.setPathEffect(effect)
  effect?.delete()
  return pen
}

/** The pen a layer's stroke asks for, with the layer's caps and joins where it sets none. */
function layerPen({ node, stroke, color }: Stroking): PenStyle {
  return {
    color,
    opacity: stroke.opacity,
    width: stroke.weight,
    cap: stroke.cap ?? node.strokeCap,
    join: stroke.join ?? node.strokeJoin,
    miter: node.strokeMiterLimit
  }
}

/** Loads the fill brush with a stroke, for outlines and heads drawn as filled shapes. */
function strokeFill({ r, stroke, color }: Stroking): Paint {
  r.brushes.fill.setColor(skiaColor(r.ck, color, stroke.opacity))
  return r.brushes.fill
}

function strokeShader({ r, graph }: Studio, node: SceneNode, index: number) {
  const stroke = node.strokes[index]
  if (drawsGradient(stroke)) {
    // Unlike a fill's, every stop of a stroke follows the stroke's own binding.
    return r.gradients.shader(stroke, node, (color) =>
      resolveStopColor('strokes', color, index, node, graph)
    )
  }
  return drawsImage(stroke) ? r.images.shader(stroke, node, graph.images) : null
}

/** Hands `draw` each visible stroke, bottom first, with its shader on the brushes. */
export function paintStrokes(
  on: Drawing,
  node: SceneNode,
  draw: (stroking: Stroking) => void
): void {
  const { brushes } = on.r
  for (const [index, stroke] of node.strokes.entries()) {
    if (!stroke.visible) continue
    brushes.loadShader(strokeShader(on, node, index))
    const color = resolvePaintColor('strokes', stroke.color, index, node, on.graph)
    try {
      draw({ ...on, node, stroke, color })
    } finally {
      brushes.empty()
    }
  }
}

/** Everything but the layer, out to its own size on every side: where an outside stroke shows. */
function outsideOf({ r: { ck }, node }: Stroking, body: Path): Path | null {
  const around = new ck.PathBuilder()
  around.addRect(ck.LTRBRect(-node.width, -node.height, node.width * 2, node.height * 2))
  const aroundPath = around.detachAndDelete()
  const outside = ck.Path.MakeFromOp(aroundPath, body, ck.PathOp.Difference)
  aroundPath.delete()
  return outside
}

/**
 * Strokes `outline` on the side its alignment asks for. Skia only strokes along the middle, so
 * the other two draw twice as wide with the wrong half clipped off.
 */
function strokeAligned(stroking: Stroking, pen: PenStyle, outline: Shape, body: () => Path): void {
  const { r, canvas, node, stroke } = stroking
  if (stroke.align === 'CENTER') {
    drawShape(canvas, outline, setPen(r, pen))
    return
  }
  canvas.save()
  if (stroke.align === 'INSIDE') {
    if (outline.kind === 'rrect') clipToShape(r.ck, canvas, outline)
    else withShape(boxShape(r.ck, node), (box) => clipToShape(r.ck, canvas, box))
  } else {
    const bodyOutline = body()
    const outside = outsideOf(stroking, bodyOutline)
    bodyOutline.delete()
    if (!outside) {
      canvas.restore()
      return
    }
    canvas.clipPath(outside, r.ck.ClipOp.Intersect, true)
    outside.delete()
  }
  drawShape(canvas, outline, setPen(r, { ...pen, width: pen.width * 2 }))
  canvas.restore()
}

/** Draws each side of a box at its own weight, as a line along that side. */
function strokeSides({ r, canvas, node, stroke }: Stroking, pen: PenStyle): void {
  const { width: w, height: h } = node
  const sides = [
    { weight: node.borderTopWeight, line: [0, 0, w, 0], inward: [0, 1] },
    { weight: node.borderRightWeight, line: [w, 0, w, h], inward: [-1, 0] },
    { weight: node.borderBottomWeight, line: [0, h, w, h], inward: [0, -1] },
    { weight: node.borderLeftWeight, line: [0, 0, 0, h], inward: [1, 0] }
  ]
  const shift = { INSIDE: 0.5, CENTER: 0, OUTSIDE: -0.5 }[stroke.align]
  for (const { weight, line, inward } of sides) {
    if (weight <= 0) continue
    const [dx, dy] = inward.map((axis) => axis * shift * weight)
    const [x1, y1, x2, y2] = line
    canvas.drawLine(x1 + dx, y1 + dy, x2 + dx, y2 + dy, setPen(r, { ...pen, width: weight }))
  }
}

const BOX_TYPES = new Set<SceneNode['type']>([
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'FRAME',
  'GROUP',
  'SECTION',
  'COMPONENT',
  'INSTANCE'
])

function strokeLayerOutline(stroking: Stroking): void {
  const { r, node, stroke } = stroking
  const pen = { ...layerPen(stroking), dash: stroke.dashPattern }
  if (node.independentStrokeWeights && BOX_TYPES.has(node.type)) {
    strokeSides(stroking, pen)
    return
  }
  withShape(strokedShape(r.ck, r.paths, node), (outline) =>
    strokeAligned(stroking, pen, outline, () => bodyPath(r.ck, r.paths, node))
  )
}

/** The box a section or a component set is drawn as: rounded by its one radius, never smoothed. */
export function plateShape(node: SceneNode): Shape {
  const all = node.cornerRadius
  return roundedBox([0, 0, node.width, node.height], [all, all, all, all])
}

function strokePlateOutline(stroking: Stroking, pen: PenStyle): void {
  const { r, node } = stroking
  const outline = nodeHasSmoothCorners(node) ? boxShape(r.ck, node) : plateShape(node)
  withShape(outline, (shape) =>
    strokeAligned(stroking, pen, shape, () => {
      const body = new r.ck.PathBuilder()
      if (shape.kind === 'paths') for (const path of shape.paths) body.addPath(path)
      else if (shape.kind !== 'line') body.addRRect(shape.box)
      return body.detachAndDelete()
    })
  )
}

export function strokeSection(stroking: Stroking): void {
  if (stroking.node.independentStrokeWeights) strokeSides(stroking, layerPen(stroking))
  else strokePlateOutline(stroking, layerPen(stroking))
}

/** A component set's dashes run along its sides only, between corners drawn solid. */
export function strokeComponentSet(stroking: Stroking): void {
  const { r, canvas, node, stroke } = stroking
  const pen = layerPen(stroking)
  if (!stroke.dashPattern?.length) {
    strokePlateOutline(stroking, pen)
    return
  }
  const inset = { INSIDE: 0.5, CENTER: 0, OUTSIDE: -0.5 }[stroke.align] * stroke.weight
  // Skia fits a rounded box's radius to its sides; the dashed outline has to match that fill.
  const fitted = Math.min(node.cornerRadius, node.width / 2, node.height / 2)
  const radius = Math.max(0, fitted - inset)
  const [left, top, right, bottom] = [inset, inset, node.width - inset, node.height - inset]
  const [x1, y1, x2, y2] = [left + radius, top + radius, right - radius, bottom - radius]
  const size = radius * 2
  const corner = (x: number, y: number, from: number, paint: Paint) =>
    canvas.drawArc(r.ck.LTRBRect(x, y, x + size, y + size), from, 90, false, paint)

  const solid = setPen(r, { ...pen, cap: 'NONE' })
  corner(left, top, 180, solid)
  corner(right - size, top, 270, solid)
  corner(right - size, bottom - size, 0, solid)
  corner(left, bottom - size, 90, solid)

  const dash = stroke.dashPattern
  const dashed = setPen(r, { ...pen, cap: 'NONE', dash, phase: dash[1] ?? 0 })
  canvas.drawLine(x1, top, x2, top, dashed)
  canvas.drawLine(right, y1, right, y2, dashed)
  canvas.drawLine(x2, bottom, x1, bottom, dashed)
  canvas.drawLine(left, y2, left, y1, dashed)
}

function drawArrowHead({ r, canvas, stroke, color }: Stroking, end: ArrowEndpoint): void {
  const { x, y, angle, cap } = end
  if (cap === 'ARROW_EQUILATERAL') {
    const points = equilateralArrowPoints({ x, y, angle }, stroke.weight)
    const outline = new r.ck.PathBuilder()
    outline.addPolygon(
      points.flatMap((point) => [point.x, point.y]),
      true
    )
    const head = outline.detachAndDelete()
    r.brushes.fill.setColor(skiaColor(r.ck, color, stroke.opacity))
    canvas.drawPath(head, r.brushes.fill)
    head.delete()
    return
  }
  const pen = setPen(r, { color, opacity: stroke.opacity, width: stroke.weight })
  for (const { from, to } of arrowLinesSegments({ x, y, angle }, stroke.weight))
    canvas.drawLine(from.x, from.y, to.x, to.y, pen)
}

/** Heads go on over the shaft, whichever way it was drawn, at a line's or a vector's open ends. */
function drawArrowHeads(stroking: Stroking): void {
  const { node, stroke } = stroking
  const cap = stroke.cap ?? node.strokeCap
  let ends: ArrowEndpoint[] = []
  if (node.type === 'LINE') {
    ends = lineArrowEndpoints(node.width, node.height, cap, node.vectorNetwork)
  } else if (node.type === 'VECTOR' && node.vectorNetwork) {
    ends = collectArrowEndpoints(node.vectorNetwork, cap)
  }
  for (const end of ends) drawArrowHead(stroking, end)
}

/** The outline a width profile or a brush gives a stroke, in the layer's own coordinates. */
export function strokeOutlinePath(r: SkiaRenderer, node: SceneNode, stroke: Stroke): Path | null {
  const polygons = strokeOutlinePolygons(node, stroke)
  if (!polygons) return null
  const outline = new r.ck.PathBuilder()
  for (const polygon of polygons) if (polygon.length >= 6) outline.addPolygon(polygon, true)
  return outline.detachAndDelete()
}

function strokedOutlines({ r, node, stroke }: Stroking, lines: readonly Path[]): Path[] {
  return lines.flatMap((line) => {
    const outline = line.makeStroked({
      width: stroke.weight,
      miter_limit: node.strokeMiterLimit,
      cap: strokeCap(r, stroke.cap),
      join: strokeJoin(r, stroke.join)
    })
    return outline ? [outline] : []
  })
}

/** Strokes a vector's paths: as filled outlines, unless they are dashed. */
function strokeVectorPaths(
  stroking: Stroking,
  lines: readonly Path[],
  kind: 'network' | 'segments'
): void {
  const { r, canvas, stroke, node } = stroking
  if (stroke.dashPattern?.length) {
    const { cap, join, dashPattern: dash } = stroke
    const pen = setPen(r, { ...layerPen(stroking), cap, join, dash })
    for (const line of lines) canvas.drawPath(line, pen)
    return
  }
  const { weight, cap = '', join = '' } = stroke
  const style = `${kind}|${weight}|${cap}|${join}|${node.strokeMiterLimit}`
  const outlines = r.paths.outlines(node, style, () => strokedOutlines(stroking, lines))
  const paint = strokeFill(stroking)
  for (const outline of outlines) canvas.drawPath(outline, paint)
}

/**
 * Strokes the closed part of a vector on the side its alignment asks for, twice as wide with the
 * wrong half clipped off, and its open part along the middle. False when nothing is closed.
 */
function strokeBesideVector(stroking: Stroking): boolean {
  const { r, canvas, node, stroke } = stroking
  if (node.type !== 'VECTOR' || stroke.align === 'CENTER') return false
  const { closed, open } = r.paths.parts(node)
  if (closed.length === 0) return false

  const pen = { ...layerPen(stroking), dash: stroke.dashPattern }
  const doubled = setPen(r, { ...pen, width: pen.width * 2 })
  const isInside = stroke.align === 'INSIDE'
  const side = isInside ? r.ck.ClipOp.Intersect : r.ck.ClipOp.Difference
  // Inside, each shape alone: clips add up, and two shapes apart would leave nothing to draw on.
  for (const group of isInside ? closed.map((path) => [path]) : [closed]) {
    canvas.save()
    for (const path of group) canvas.clipPath(path, side, true)
    for (const path of group) canvas.drawPath(path, doubled)
    canvas.restore()
  }
  const centered = setPen(r, pen)
  for (const path of open) canvas.drawPath(path, centered)
  return true
}

/** Fills the stroke outline a file saved, kept inside the layer's box for an inside stroke. */
function fillSavedOutline(stroking: Stroking, outlines: readonly Path[]): void {
  const { r, canvas, node, stroke } = stroking
  canvas.save()
  // Only the open path of a vector comes here with a side, and it has none.
  if (stroke.align === 'INSIDE' && node.type !== 'VECTOR')
    withShape(boxShape(r.ck, node), (inside) => clipToShape(r.ck, canvas, inside))
  const paint = strokeFill(stroking)
  for (const outline of outlines) canvas.drawPath(outline, paint)
  canvas.restore()
}

function strokeShaft(stroking: Stroking): void {
  const { r, node, stroke } = stroking
  const vector = node.type === 'VECTOR'
  // An unfilled vector stroked along its middle is only its lines, each with caps of its own.
  const onlyLines =
    stroke.align === 'CENTER' && node.cornerRadius === 0 && !node.fills.some((fill) => fill.visible)
  const segments = vector && onlyLines ? r.paths.segments(node) : null
  if (segments) {
    strokeVectorPaths(stroking, segments, 'segments')
    return
  }
  const saved = r.paths.strokeGeometry(node)
  if (saved && (vector || node.type === 'TEXT' || stroke.align === 'INSIDE')) {
    fillSavedOutline(stroking, saved)
    return
  }
  const network = vector ? r.paths.network(node) : null
  if (network) strokeVectorPaths(stroking, network, 'network')
  else strokeLayerOutline(stroking)
}

/** Draws a layer's stroke the way its shape, its saved outline or its brush asks for. */
export function strokeLayer(stroking: Stroking): void {
  const { r, canvas, node, stroke } = stroking
  const shaped = strokeOutlinePath(r, node, stroke)
  if (shaped) {
    canvas.drawPath(shaped, strokeFill(stroking))
    shaped.delete()
    return
  }
  if (strokeBesideVector(stroking)) {
    drawArrowHeads(stroking)
    return
  }
  if (node.type === 'VECTOR' && node.vectorNetwork && stroke.dashPattern?.length) {
    // Dashes run on through a vector's corners, so they follow its joined-up centre line.
    const line = vectorNetworkToCenterlinePath(r.ck, node.vectorNetwork)
    strokeVectorPaths(stroking, [line], 'network')
    line.delete()
  } else strokeShaft(stroking)
  drawArrowHeads(stroking)
}
