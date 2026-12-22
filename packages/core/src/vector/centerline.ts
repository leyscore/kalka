import type { CanvasKit, Path } from 'canvaskit-wasm'

import type { VectorNetwork } from '@kalka/scene-graph'
import { radToDeg } from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'

import { drawOpenPaths } from './drawing'
import { segmentsAtVertices } from './parts'

/** An arc of a circle, in degrees clockwise on screen from its right side. */
interface CircleArc {
  cx: number
  cy: number
  r: number
  startAngleDeg: number
  sweepDeg: number
}

const FULL_TURN = 360
/** Below six points a closed outline is too short to be a band with two sides. */
const FEWEST_BAND_POINTS = 6
/** A band is at most this wide for its length, and its width varies at most this much. */
const WIDEST_BAND = 0.5
const UNEVEN_WIDTH = 0.5
/** A turn sharper than this is a corner of the band, not part of its curve. */
const CORNER_TURN = Math.PI / 3

function distance(a: Vector, b: Vector): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** The center of the circle through three points, or null when they are in line. */
function circleCenter(first: Vector, middle: Vector, last: Vector): Vector | null {
  const a = { x: middle.x - first.x, y: middle.y - first.y }
  const b = { x: last.x - first.x, y: last.y - first.y }
  const cross = 2 * (a.x * b.y - a.y * b.x)
  if (Math.abs(cross) < 1e-6) return null
  const squaredA = a.x * a.x + a.y * a.y
  const squaredB = b.x * b.x + b.y * b.y
  return {
    x: (b.y * squaredA - a.y * squaredB) / cross,
    y: (a.x * squaredB - b.x * squaredA) / cross
  }
}

/**
 * The arc that runs through all the points in order, or null when they are not on one circle to
 * within half a pixel or a hundredth of its radius.
 */
export function fitCircleArc(points: Vector[]): CircleArc | null {
  if (points.length < 3) return null
  const first = points[0]
  const middle = points[Math.floor(points.length / 2)]
  const last = points[points.length - 1]
  const toCenter = circleCenter(first, middle, last)
  if (!toCenter) return null
  const cx = first.x + toCenter.x
  const cy = first.y + toCenter.y
  const r = Math.hypot(toCenter.x, toCenter.y)
  if (!Number.isFinite(r) || r <= 0) return null

  const tolerance = Math.max(0.5, r * 0.01)
  const strays = (p: Vector) => Math.abs(Math.hypot(p.x - cx, p.y - cy) - r) > tolerance
  if (points.some(strays)) return null

  const angleOf = (p: Vector) => radToDeg(Math.atan2(p.y - cy, p.x - cx))
  const turnBetween = (from: number, to: number) =>
    (((to - from) % FULL_TURN) + FULL_TURN) % FULL_TURN
  const startAngleDeg = angleOf(first)
  const endAngle = angleOf(last)
  const clockwise = turnBetween(startAngleDeg, endAngle)
  // The arc goes the way round that passes its middle point.
  const passesMiddle = turnBetween(startAngleDeg, angleOf(middle)) <= clockwise
  const sweepDeg = passesMiddle ? clockwise : -turnBetween(endAngle, startAngleDeg)
  return { cx, cy, r, startAngleDeg, sweepDeg }
}

/** The points of a path that is one closed loop, in order from the first, or null for any other. */
function loopOrder({ vertices, segments }: VectorNetwork): number[] | null {
  const around = segmentsAtVertices(segments)
  if (around.size !== vertices.length) return null
  if ([...around.values()].some((at) => at.length !== 2)) return null

  const ordered = [0]
  const walked = new Set<number>()
  while (ordered.length < vertices.length) {
    const vertex = ordered[ordered.length - 1]
    const index = around.get(vertex)?.find((segment) => !walked.has(segment))
    if (index === undefined) return null
    walked.add(index)
    const { start, end } = segments[index]
    ordered.push(start === vertex ? end : start)
  }
  return ordered
}

/**
 * The points in order of a closed outline that is a thin band folded back on itself, such as a
 * stroke stored as its outline: point by point, its two halves run side by side at an even width.
 */
export function isClosedThinCrescent(network: VectorNetwork): { ordered: number[] } | null {
  const { vertices, segments } = network
  const count = vertices.length
  if (count < FEWEST_BAND_POINTS || count % 2 !== 0 || segments.length !== count) return null
  const ordered = loopOrder(network)
  if (!ordered) return null

  const half = count / 2
  const at = (place: number) => vertices[ordered[place]]
  let length = 0
  let widthSum = 0
  const widths: number[] = []
  for (let place = 0; place < half; place++) {
    if (place > 0) length += distance(at(place - 1), at(place))
    const width = distance(at(place), at(count - 1 - place))
    widths.push(width)
    widthSum += width
  }
  const width = widthSum / half
  if (length <= 0 || width > length * WIDEST_BAND) return null

  const variance = widths.reduce((sum, each) => sum + (each - width) ** 2, 0) / half
  return width > 0 && Math.sqrt(variance) / width > UNEVEN_WIDTH ? null : { ordered }
}

/** Points halfway across the band, along it, or null when it does not have two square ends. */
function bandMiddle({ vertices }: VectorNetwork, ordered: readonly number[]): Vector[] | null {
  const count = ordered.length
  const at = (place: number) => vertices[ordered[(place + count) % count]]
  const direction = (place: number): Vector => {
    const from = at(place)
    const to = at(place + 1)
    const length = distance(to, from) || 1
    return { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
  }
  const isCorner = (place: number) => {
    const arriving = direction(place - 1)
    const leaving = direction(place)
    const cosine = arriving.x * leaving.x + arriving.y * leaving.y
    return Math.acos(Math.max(-1, Math.min(1, cosine))) > CORNER_TURN
  }
  // An end of the band is an edge between two corners.
  const corners = ordered.map((_, place) => isCorner(place))
  const ends = [...corners.keys()].filter((place) => corners[place] && corners[(place + 1) % count])
  if (ends.length !== 2) return null

  const [firstEnd, secondEnd] = ends
  const sideLength = Math.min(secondEnd - firstEnd, count - (secondEnd - firstEnd))
  if (sideLength < 2) return null
  // One side runs on from the first end while the other comes back to it.
  return Array.from({ length: sideLength }, (_, step) => {
    const there = at(firstEnd + 1 + step)
    const back = at(firstEnd - step)
    return { x: (there.x + back.x) / 2, y: (there.y + back.y) / 2 }
  })
}

/** The line to stroke for a path: down the middle of a thin band, or else the path itself. */
export function vectorNetworkToCenterlinePath(ck: CanvasKit, network: VectorNetwork): Path {
  const path = new ck.PathBuilder()
  const band = isClosedThinCrescent(network)
  const middle = band && bandMiddle(network, band.ordered)
  if (!middle) {
    drawOpenPaths(path, network)
    return path.detachAndDelete()
  }
  const arc = fitCircleArc(middle)
  if (arc) {
    const { cx, cy, r } = arc
    path.addArc(ck.LTRBRect(cx - r, cy - r, cx + r, cy + r), arc.startAngleDeg, arc.sweepDeg)
    return path.detachAndDelete()
  }
  const [start, ...rest] = middle
  path.moveTo(start.x, start.y)
  for (const { x, y } of rest) path.lineTo(x, y)
  return path.detachAndDelete()
}
