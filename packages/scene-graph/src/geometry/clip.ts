import type { Vector } from '../primitives'
import type { VisualBounds } from './extent'
import { Extent } from './extent'

/** Which side of the line through `from` and `to` a point lies on: the sign tells, 0 is on it. */
function sideOf(from: Vector, to: Vector, point: Vector): number {
  return (to.x - from.x) * (point.y - from.y) - (to.y - from.y) * (point.x - from.x)
}

/** Where the segment from `start` to `end` crosses the line through `from` and `to`. */
function crossing(start: Vector, end: Vector, from: Vector, to: Vector): Vector {
  const run = { x: end.x - start.x, y: end.y - start.y }
  const edge = { x: to.x - from.x, y: to.y - from.y }
  const slant = run.x * edge.y - run.y * edge.x
  if (slant === 0) return start
  const t = ((from.x - start.x) * edge.y - (from.y - start.y) * edge.x) / slant
  return { x: start.x + t * run.x, y: start.y + t * run.y }
}

/** What is left of a polygon on the side of a line where `turn` times the side is positive. */
function keepSide(polygon: Vector[], from: Vector, to: Vector, turn: 1 | -1): Vector[] {
  const kept: Vector[] = []
  let previous = polygon[polygon.length - 1]
  let previousIn = turn * sideOf(from, to, previous) >= 0
  for (const point of polygon) {
    const pointIn = turn * sideOf(from, to, point) >= 0
    if (pointIn !== previousIn) kept.push(crossing(previous, point, from, to))
    if (pointIn) kept.push(point)
    previous = point
    previousIn = pointIn
  }
  return kept
}

function centerOf(points: Vector[]): Vector {
  let x = 0
  let y = 0
  for (const point of points) {
    x += point.x
    y += point.y
  }
  return { x: x / points.length, y: y / points.length }
}

/**
 * The part of a polygon inside a convex clip, such as a turned frame that clips its content, or
 * null when nothing is left. The clip's corners may go round either way; fewer than three of them
 * clip nothing. The result stays a polygon, so clipping again by an outer frame can't bring back
 * a corner that this one cut off.
 */
export function clipPolygon(subject: Vector[], clipCorners: Vector[]): Vector[] | null {
  if (clipCorners.length < 3) return subject
  const inside = centerOf(clipCorners)
  let polygon = subject
  for (const [index, from] of clipCorners.entries()) {
    if (polygon.length === 0) return null
    const to = clipCorners[(index + 1) % clipCorners.length]
    polygon = keepSide(polygon, from, to, sideOf(from, to, inside) >= 0 ? 1 : -1)
  }
  return polygon.length === 0 ? null : polygon
}

/** The box around the part of `bounds` inside a convex clip, or null when no area is left. */
export function clipBoundsToPolygon(
  bounds: VisualBounds,
  clipCorners: Vector[]
): VisualBounds | null {
  if (clipCorners.length < 3) return bounds
  const { minX, minY, maxX, maxY } = bounds
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY }
  ]
  const extent = new Extent()
  for (const point of clipPolygon(corners, clipCorners) ?? []) extent.addPoint(point.x, point.y)
  const clipped = extent.toBounds()
  return clipped.minX < clipped.maxX && clipped.minY < clipped.maxY ? clipped : null
}
