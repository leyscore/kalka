import type { VectorNetwork, VectorSegment } from '@kalka/scene-graph'
import { Extent } from '@kalka/scene-graph/geometry'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { cubicExtrema, pointOnCubic, type CubicPoints } from './curve'

export interface NearestResult {
  t: number
  x: number
  y: number
  distance: number
}

export interface NetworkNearestResult extends NearestResult {
  segmentIndex: number
}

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
    const { p0, cp1, cp2, p3 } = curve
    const turns = [
      ...cubicExtrema(p0.x, cp1.x, cp2.x, p3.x),
      ...cubicExtrema(p0.y, cp1.y, cp2.y, p3.y)
    ]
    for (const t of turns) {
      const { x, y } = pointOnCubic(curve, t)
      extent.addPoint(x, y)
    }
  }
  return extent.toRect()
}

/** The nearest point on a curve: samples along it, then again ever closer around the best one. */
export function nearestPointOnCubic(
  px: number,
  py: number,
  p0: Vector,
  cp1: Vector,
  cp2: Vector,
  p3: Vector,
  coarseSamples: number = COARSE_SAMPLES
): NearestResult {
  const curve = { p0, cp1, cp2, p3 }
  let from = 0
  let to = 1
  let nearest: NearestResult = { t: 0, x: p0.x, y: p0.y, distance: Infinity }

  for (let round = 0; round <= FINE_ROUNDS; round++) {
    const samples = round === 0 ? coarseSamples : FINE_SAMPLES
    const step = (to - from) / samples
    let least = Infinity
    for (let sample = 0; sample <= samples; sample++) {
      const t = from + step * sample
      const { x, y } = pointOnCubic(curve, t)
      const squared = (x - px) * (x - px) + (y - py) * (y - py)
      if (squared >= least) continue
      least = squared
      nearest = { t, x, y, distance: squared }
    }
    from = Math.max(0, nearest.t - step)
    to = Math.min(1, nearest.t + step)
  }
  return { ...nearest, distance: Math.sqrt(nearest.distance) }
}

function nearestPointOnLine(px: number, py: number, from: Vector, to: Vector): NearestResult {
  const run = { x: to.x - from.x, y: to.y - from.y }
  const squaredLength = run.x * run.x + run.y * run.y
  const along = (px - from.x) * run.x + (py - from.y) * run.y
  const t = squaredLength < 1e-12 ? 0 : Math.max(0, Math.min(1, along / squaredLength))
  const x = from.x + t * run.x
  const y = from.y + t * run.y
  return { t, x, y, distance: Math.hypot(x - px, y - py) }
}

/** The least a curve can be away from a point: it never leaves the box around its four points. */
function leastDistance(px: number, py: number, { p0, cp1, cp2, p3 }: CubicPoints): number {
  const left = Math.min(p0.x, cp1.x, cp2.x, p3.x)
  const right = Math.max(p0.x, cp1.x, cp2.x, p3.x)
  const top = Math.min(p0.y, cp1.y, cp2.y, p3.y)
  const bottom = Math.max(p0.y, cp1.y, cp2.y, p3.y)
  return Math.hypot(Math.max(left - px, 0, px - right), Math.max(top - py, 0, py - bottom))
}

/** The point of the path nearest to a place, or null when all of it is beyond `threshold`. */
export function nearestPointOnNetwork(
  px: number,
  py: number,
  network: VectorNetwork,
  threshold: number
): NetworkNearestResult | null {
  let best: NetworkNearestResult | null = null
  for (const [segmentIndex, segment] of network.segments.entries()) {
    const curve = segmentToAbsolute(network, segmentIndex)
    const { p0, cp1, cp2, p3 } = curve
    const reach = Math.min(threshold, best?.distance ?? Infinity)
    if (leastDistance(px, py, curve) > reach + REACH_SLACK) continue
    const nearest = isLineSegment(segment)
      ? nearestPointOnLine(px, py, p0, p3)
      : nearestPointOnCubic(px, py, p0, cp1, cp2, p3)
    if (nearest.distance > threshold || (best && nearest.distance >= best.distance)) continue
    best = { ...nearest, segmentIndex }
  }
  return best
}
