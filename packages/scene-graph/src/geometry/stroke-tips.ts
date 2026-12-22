import { DEFAULT_STROKE_MITER_LIMIT } from '../constants'
import type { Rect, Vector } from '../primitives'
import type { Stroke, StrokeCap, StrokeJoin, VectorNetwork, VectorSegment } from '../types'
import { Extent } from './extent'
import { outsideWeight } from './overflow'
import { polygonVertices } from './polygon'

/** What the corners and the ends of a layer's strokes are measured from. */
export interface TippedNode {
  type?: string
  width: number
  height: number
  strokes?: Stroke[]
  strokeCap?: StrokeCap
  strokeJoin?: StrokeJoin
  strokeMiterLimit?: number
  pointCount?: number
  starInnerRadius?: number
  vectorNetwork?: VectorNetwork | null
}

/** A corner of a path, with the directions its sides leave it in; an open end has one. */
interface Corner {
  at: Vector
  sides: Vector[]
}

function direction(from: Vector, to: Vector): Vector | null {
  const x = to.x - from.x
  const y = to.y - from.y
  const length = Math.hypot(x, y)
  return length > 0 ? { x: x / length, y: y / length } : null
}

const shifted = (point: Vector, by: Vector): Vector => ({ x: point.x + by.x, y: point.y + by.y })

/** Where a segment heads from one of its ends: along its handle, or to the next point it has. */
function leaving(
  { vertices }: VectorNetwork,
  { start, end, tangentStart, tangentEnd }: VectorSegment,
  fromStart: boolean
): Vector | null {
  const points = [
    vertices[start],
    shifted(vertices[start], tangentStart),
    shifted(vertices[end], tangentEnd),
    vertices[end]
  ]
  if (!fromStart) points.reverse()
  for (const point of points.slice(1)) {
    const found = direction(points[0], point)
    if (found) return found
  }
  return null
}

function networkCorners(network: VectorNetwork): Corner[] {
  const corners = network.vertices.map(({ x, y }): Corner => ({ at: { x, y }, sides: [] }))
  for (const segment of network.segments) {
    for (const fromStart of [true, false]) {
      const side = leaving(network, segment, fromStart)
      if (side) corners[fromStart ? segment.start : segment.end].sides.push(side)
    }
  }
  return corners
}

function ringCorners(points: readonly Vector[]): Corner[] {
  return points.map((at, index) => {
    const around = [points.at(index - 1), points[(index + 1) % points.length]]
    return { at, sides: around.flatMap((next) => (next && direction(at, next)) ?? []) }
  })
}

function cornersOf(node: TippedNode): Corner[] {
  const { type = '', width, height, pointCount, starInnerRadius = 1, vectorNetwork } = node
  if ((type === 'STAR' || type === 'POLYGON') && pointCount)
    return ringCorners(polygonVertices({ type, width, height, pointCount, starInnerRadius }))
  if (type === 'VECTOR' && vectorNetwork) return networkCorners(vectorNetwork)
  if (type !== 'LINE') return []
  const ends = [
    { x: 0, y: 0 },
    { x: width, y: height }
  ]
  return ends.map((at, index) => {
    const side = direction(at, ends[1 - index])
    return { at, sides: side ? [side] : [] }
  })
}

/** The point two sides are joined in, `reach` away from the line each follows. */
function miterTip({ x, y }: Vector, a: Vector, b: Vector, reach: number, limit: number) {
  const halfAngleSine = Math.hypot(a.x - b.x, a.y - b.y) / 2
  const back = Math.hypot(a.x + b.x, a.y + b.y)
  // Past the limit a corner is cut off, and one that runs straight on has no tip.
  if (halfAngleSine * limit < 1 || back < 1e-6) return null
  const length = reach / halfAngleSine / back
  return { x: x - (a.x + b.x) * length, y: y - (a.y + b.y) * length }
}

function* tipsOf({ at, sides }: Corner, stroke: Stroke, node: TippedNode): Generator<Vector> {
  const reach = outsideWeight(stroke)
  if (sides.length === 1 && (stroke.cap ?? node.strokeCap) === 'SQUARE') {
    const [{ x, y }] = sides
    yield { x: at.x + (y - x) * reach, y: at.y - (x + y) * reach }
    yield { x: at.x - (x + y) * reach, y: at.y + (x - y) * reach }
  }
  if ((stroke.join ?? node.strokeJoin ?? 'MITER') !== 'MITER') return
  const limit = node.strokeMiterLimit ?? DEFAULT_STROKE_MITER_LIMIT
  for (const [index, side] of sides.entries()) {
    for (const other of sides.slice(index + 1)) {
      const tip = miterTip(at, side, other, reach, limit)
      if (tip) yield tip
    }
  }
}

/**
 * The box around the pointed corners and the square ends of a layer's strokes, in its own space.
 * They reach farther out than the weight of the stroke. Null when it has none.
 */
export function strokeTipBounds(node: TippedNode): Rect | null {
  const strokes = node.strokes?.filter((stroke) => stroke.visible && outsideWeight(stroke) > 0)
  if (!strokes?.length) return null
  const extent = new Extent()
  for (const corner of cornersOf(node)) {
    for (const stroke of strokes)
      for (const { x, y } of tipsOf(corner, stroke, node)) extent.addPoint(x, y)
  }
  return extent.isEmpty ? null : extent.toRect()
}
