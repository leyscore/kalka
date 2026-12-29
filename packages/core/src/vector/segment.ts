import type { VectorNetwork, VectorSegment } from '@kalka/scene-graph'
import { Extent } from '@kalka/scene-graph/geometry'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { cubicExtrema, pointOnCubic, type CubicPoints } from './curve'

/** The point of a curve nearest to a place: where it is along the curve, and how far away. */
export type NearestResult = Vector & Record<'t' | 'distance', number>

export type NetworkNearestResult = NearestResult & { segmentIndex: number }

const COARSE_SAMPLES = 64
const FINE_SAMPLES = 4
const FINE_ROUNDS = 5
/** Room for rounding when a curve is ruled out by the box around its points. */
const REACH_SLACK = 1e-6

/** A segment's curve, whose handles the network keeps relative to their points. */
export function segmentToAbsolute(network: VectorNetwork, segmentIndex: number): CubicPoints {
  const { start, end, tangentStart, tangentEnd } = network.segments[segmentIndex]
  const from = network.vertices[start]
  const to = network.vertices[end]
  return {
    p0: { x: from.x, y: from.y },
    cp1: { x: from.x + tangentStart.x, y: from.y + tangentStart.y },
    cp2: { x: to.x + tangentEnd.x, y: to.y + tangentEnd.y },
    p3: { x: to.x, y: to.y }
  }
}

/** The same segment, named from its other end. */
export function reversedSegment(segment: VectorSegment): VectorSegment {
  return {
    start: segment.end,
    end: segment.start,
    tangentStart: { ...segment.tangentEnd },
    tangentEnd: { ...segment.tangentStart }
  }
}

/** Whether no handle bends the segment. */
export function isLineSegment({ tangentStart, tangentEnd }: VectorSegment): boolean {
  return tangentStart.x === 0 && tangentStart.y === 0 && tangentEnd.x === 0 && tangentEnd.y === 0
}

/** The box around the drawn path: its points and the furthest its curves bulge, not the handles. */
export function computeAccurateBounds(network: VectorNetwork): Rect {
  const extent = new Extent()
  for (const { x, y } of network.vertices) extent.addPoint(x, y)
  if (extent.isEmpty) return extent.toRect()
  for (let index = 0; index < network.segments.length; index++) {
    const curve = segmentToAbsolute(network, index)
    for (const t of [...cubicExtrema(curve, 'x'), ...cubicExtrema(curve, 'y')]) {
      const { x, y } = pointOnCubic(curve, t)
      extent.addPoint(x, y)
    }
  }
  return extent.toRect()
}

/** The nearest point on a curve: samples along it, then again ever closer around the best one. */
export function nearestPointOnCubic(place: Vector, curve: CubicPoints): NearestResult {
  let from = 0
  let to = 1
  let nearest: NearestResult = { t: 0, x: curve.p0.x, y: curve.p0.y, distance: Infinity }

  for (let round = 0; round <= FINE_ROUNDS; round++) {
    const samples = round === 0 ? COARSE_SAMPLES : FINE_SAMPLES
    const step = (to - from) / samples
    let least = Infinity
    for (let sample = 0; sample <= samples; sample++) {
      const t = from + step * sample
      const { x, y } = pointOnCubic(curve, t)
      const squared = (x - place.x) * (x - place.x) + (y - place.y) * (y - place.y)
      if (squared >= least) continue
      least = squared
      nearest = { t, x, y, distance: squared }
    }
    from = Math.max(0, nearest.t - step)
    to = Math.min(1, nearest.t + step)
  }
  return { ...nearest, distance: Math.sqrt(nearest.distance) }
}

function nearestPointOnLine(place: Vector, { p0: from, p3: to }: CubicPoints): NearestResult {
  const run = { x: to.x - from.x, y: to.y - from.y }
  const squaredLength = run.x * run.x + run.y * run.y
  const along = (place.x - from.x) * run.x + (place.y - from.y) * run.y
  const t = squaredLength < 1e-12 ? 0 : Math.max(0, Math.min(1, along / squaredLength))
  const x = from.x + t * run.x
  const y = from.y + t * run.y
  return { t, x, y, distance: Math.hypot(x - place.x, y - place.y) }
}

/** The least a curve can be away from a point: it never leaves the box around its four points. */
function leastDistance({ x, y }: Vector, { p0, cp1, cp2, p3 }: CubicPoints): number {
  const left = Math.min(p0.x, cp1.x, cp2.x, p3.x)
  const right = Math.max(p0.x, cp1.x, cp2.x, p3.x)
  const top = Math.min(p0.y, cp1.y, cp2.y, p3.y)
  const bottom = Math.max(p0.y, cp1.y, cp2.y, p3.y)
  return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom))
}

/** The point of a path nearest to a place, or null when all of the path is further than `reach`. */
export function nearestPointOnNetwork(place: Vector, network: VectorNetwork, reach: number) {
  let best: NetworkNearestResult | null = null
  for (const [segmentIndex, segment] of network.segments.entries()) {
    const curve = segmentToAbsolute(network, segmentIndex)
    const beaten = Math.min(reach, best?.distance ?? Infinity)
    if (leastDistance(place, curve) > beaten + REACH_SLACK) continue
    const nearestOn = isLineSegment(segment) ? nearestPointOnLine : nearestPointOnCubic
    const nearest = nearestOn(place, curve)
    if (nearest.distance > reach || (best && nearest.distance >= best.distance)) continue
    best = { ...nearest, segmentIndex }
  }
  return best
}
