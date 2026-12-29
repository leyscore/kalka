import type { Canvas, CanvasKit, Paint, Path } from 'canvaskit-wasm'

import type { SceneNode, Stroke } from '@kalka/scene-graph'
import {
  cornerRadii,
  nodeHasRadius,
  nodeHasSmoothCorners,
  polygonVertices,
  type CornerRadii
} from '@kalka/scene-graph/geometry'

import { drawsStrokeOutline } from '#core/vector/stroke-outline'

import { smoothBoxPath } from './corners'
import type { NodePaths } from './node-paths'

/**
 * An outline ready to draw or clip to. Boxes stay boxes rather than becoming paths, since Skia
 * draws and blurs them on routes of their own. Shapes are borrowed inside `withShape`.
 */
export type Shape =
  | { kind: 'rect' | 'rrect' | 'oval'; box: Float32Array }
  | { kind: 'line'; x: number; y: number }
  /** `owned` paths were made for this shape; the others belong to the layer's cached geometry. */
  | { kind: 'paths'; paths: readonly Path[]; owned: boolean }

const ownPath = (path: Path): Shape => ({ kind: 'paths', paths: [path], owned: true })
const cachedPaths = (paths: readonly Path[]): Shape => ({ kind: 'paths', paths, owned: false })

/** A box with a radius per corner, as CanvasKit takes it. */
export function roundedBox(box: readonly number[], radii: CornerRadii): Shape {
  return {
    kind: 'rrect',
    box: Float32Array.from([...box, ...radii.flatMap((radius) => [radius, radius])])
  }
}

export interface BoxChange {
  /** How far each side moves out; negative moves in. Radii change with it. */
  grow?: number
  dx?: number
  dy?: number
}

/** A layer's box with its corners, or its ellipse: what clips, shadows and frames follow. */
export function boxShape(
  ck: CanvasKit,
  node: SceneNode,
  { grow = 0, dx = 0, dy = 0 }: BoxChange = {}
): Shape {
  const box = [dx - grow, dy - grow, dx + node.width + grow, dy + node.height + grow]
  if (node.type === 'ELLIPSE') return { kind: 'oval', box: Float32Array.from(box) }
  if (!nodeHasRadius(node)) return { kind: 'rect', box: Float32Array.from(box) }
  const radii = cornerRadii(node).map((radius) => Math.max(0, radius + grow)) as CornerRadii
  return nodeHasSmoothCorners(node)
    ? ownPath(smoothBoxPath(ck, box, radii, node.cornerSmoothing))
    : roundedBox(box, radii)
}

export function polygonPath(ck: CanvasKit, node: SceneNode): Path {
  const outline = new ck.PathBuilder()
  outline.addPolygon(
    polygonVertices(node).flatMap(({ x, y }) => [x, y]),
    true
  )
  return outline.detachAndDelete()
}

const DEGREES = 180 / Math.PI

/** An ellipse's arc, a pie from its centre, or a ring when it has an inner radius. */
export function arcPath(ck: CanvasKit, node: SceneNode): Path | null {
  const { arcData: arc, width, height } = node
  if (!arc) return null
  const from = arc.startingAngle * DEGREES
  const sweep = arc.endingAngle * DEGREES - from
  const outline = new ck.PathBuilder()
  const outer = ck.LTRBRect(0, 0, width, height)
  if (arc.innerRadius > 0) {
    const [x, y] = [width / 2, height / 2]
    const [rx, ry] = [x * arc.innerRadius, y * arc.innerRadius]
    const hole = new ck.PathBuilder()
    hole.addArc(ck.LTRBRect(x - rx, y - ry, x + rx, y + ry), from + sweep, -sweep)
    const holePath = hole.detachAndDelete()
    outline.addArc(outer, from, sweep)
    outline.addPath(holePath)
    holePath.delete()
    outline.close()
  } else if (Math.abs(sweep) >= 359.99) {
    outline.addOval(outer)
  } else {
    outline.moveTo(width / 2, height / 2)
    outline.addArc(outer, from, sweep)
    outline.close()
  }
  return outline.detachAndDelete()
}

function ellipseShape(ck: CanvasKit, paths: NodePaths, node: SceneNode): Shape {
  const saved = paths.fillGeometry(node)
  if (saved) return cachedPaths(saved)
  const arc = arcPath(ck, node)
  return arc ? ownPath(arc) : boxShape(ck, node)
}

/**
 * What a vector without regions fills when its stroke lies beside the edge of its loops: the stroke
 * and the fill then agree on which loop is a hole. Null for any other.
 */
function fillBesideStroke(paths: NodePaths, node: SceneNode): readonly Path[] | null {
  if (node.vectorNetwork?.regions.length !== 0) return null
  const isShaped = drawsStrokeOutline(node)
  const isBeside = ({ visible, align, weight }: Stroke) =>
    visible && align !== 'CENTER' && !(isShaped && weight > 0)
  if (!node.strokes.some(isBeside)) return null
  const { closed, fill } = paths.parts(node)
  return closed.length > 0 ? fill : null
}

/** What a layer's fills cover. */
export function fillShape(ck: CanvasKit, paths: NodePaths, node: SceneNode): Shape {
  switch (node.type) {
    case 'VECTOR':
      return cachedPaths(
        paths.fillGeometry(node) ?? fillBesideStroke(paths, node) ?? paths.network(node) ?? []
      )
    case 'LINE':
      return { kind: 'line', x: node.width, y: node.height }
    default:
      return strokedShape(ck, paths, node)
  }
}

/** The outline a layer's strokes run along. */
export function strokedShape(ck: CanvasKit, paths: NodePaths, node: SceneNode): Shape {
  switch (node.type) {
    case 'VECTOR':
      return cachedPaths(paths.network(node) ?? [])
    case 'ELLIPSE':
      return ellipseShape(ck, paths, node)
    case 'POLYGON':
    case 'STAR':
      return ownPath(polygonPath(ck, node))
    default:
      return boxShape(ck, node)
  }
}

/** Whether a layer's outline is a path of its own rather than its box or ellipse. */
export function isPathShaped(node: SceneNode): boolean {
  return node.type === 'POLYGON' || node.type === 'STAR' || node.type === 'VECTOR'
}

/** A layer's whole shape as one path the caller deletes; an arc or saved outline is not used. */
export function bodyPath(ck: CanvasKit, paths: NodePaths, node: SceneNode): Path {
  if (!isPathShaped(node)) return withShape(boxShape(ck, node), (box) => shapePath(ck, box))
  return withShape(strokedShape(ck, paths, node), (outline) => shapePath(ck, outline))
}

/** A shape as one path the caller deletes. */
export function shapePath(ck: CanvasKit, shape: Shape): Path {
  const path = new ck.PathBuilder()
  switch (shape.kind) {
    case 'rect':
      path.addRect(shape.box)
      break
    case 'rrect':
      path.addRRect(shape.box)
      break
    case 'oval':
      path.addOval(shape.box)
      break
    case 'line':
      path.moveTo(0, 0)
      path.lineTo(shape.x, shape.y)
      break
    case 'paths':
      for (const part of shape.paths) path.addPath(part)
  }
  return path.detachAndDelete()
}

export function drawShape(canvas: Canvas, shape: Shape, paint: Paint): void {
  switch (shape.kind) {
    case 'rect':
      canvas.drawRect(shape.box, paint)
      break
    case 'rrect':
      canvas.drawRRect(shape.box, paint)
      break
    case 'oval':
      canvas.drawOval(shape.box, paint)
      break
    case 'line':
      canvas.drawLine(0, 0, shape.x, shape.y, paint)
      break
    case 'paths':
      for (const path of shape.paths) canvas.drawPath(path, paint)
  }
}

export function clipToShape(ck: CanvasKit, canvas: Canvas, shape: Shape): void {
  const inside = ck.ClipOp.Intersect
  if (shape.kind === 'rect') canvas.clipRect(shape.box, inside, true)
  else if (shape.kind === 'rrect') canvas.clipRRect(shape.box, inside, true)
  else if (shape.kind === 'paths')
    for (const path of shape.paths) canvas.clipPath(path, inside, true)
  else {
    const path = shapePath(ck, shape)
    canvas.clipPath(path, inside, true)
    path.delete()
  }
}

/** Lends `shape` to `use` and frees what was made for it. */
export function withShape<T>(shape: Shape, use: (shape: Shape) => T): T {
  try {
    return use(shape)
  } finally {
    if (shape.kind === 'paths' && shape.owned) for (const path of shape.paths) path.delete()
  }
}

/** `path` grown by `by` pixels all round, or shrunk when negative; null when nothing is left. */
export function spreadPath(ck: CanvasKit, path: Path, by: number): Path | null {
  if (by === 0) return path.copy()
  const rim = path.makeStroked({ width: Math.abs(by) * 2, join: ck.StrokeJoin.Round })
  if (!rim) return null
  const spread = ck.Path.MakeFromOp(path, rim, by > 0 ? ck.PathOp.Union : ck.PathOp.Difference)
  rim.delete()
  return spread
}
