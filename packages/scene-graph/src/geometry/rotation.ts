import type { Vector } from '../primitives'
import { Extent } from './extent'

const HALF_TURN = 180

export function degToRad(degrees: number): number {
  return (degrees * Math.PI) / HALF_TURN
}

export function radToDeg(radians: number): number {
  return (radians * HALF_TURN) / Math.PI
}

/** Turns offsets from a center by one angle, clockwise on screen, and places them around it. */
function turnAround(cx: number, cy: number, radians: number): (dx: number, dy: number) => Vector {
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return (dx, dy) => ({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos })
}

export function rotatePoint(px: number, py: number, cx: number, cy: number, rad: number): Vector {
  return turnAround(cx, cy, rad)(px - cx, py - cy)
}

/** Corners of a box given by its center and half sizes, clockwise from its own top left. */
export function rotatedCorners(
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  rotationDeg: number
): [Vector, Vector, Vector, Vector] {
  const corner = turnAround(cx, cy, degToRad(rotationDeg))
  return [corner(-hw, -hh), corner(hw, -hh), corner(hw, hh), corner(-hw, hh)]
}

/** The upright box around a box turned about its center. */
export function rotatedBBox(
  x: number,
  y: number,
  w: number,
  h: number,
  rotationDeg: number
): { left: number; right: number; top: number; bottom: number; centerX: number; centerY: number } {
  const centerX = x + w / 2
  const centerY = y + h / 2
  // Most layers are upright; their edges stay exactly as given.
  if (rotationDeg === 0) {
    return { left: x, right: x + w, top: y, bottom: y + h, centerX, centerY }
  }
  const extent = new Extent()
  for (const corner of rotatedCorners(centerX, centerY, w / 2, h / 2, rotationDeg)) {
    extent.addPoint(corner.x, corner.y)
  }
  const { minX: left, minY: top, maxX: right, maxY: bottom } = extent.toBounds()
  return { left, right, top, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 }
}

/** What says where a layer is drawn: its place, its size, its turn, and what it is. */
export interface TurnedLayer {
  type?: string
  width: number
  height: number
  rotation?: number
}

/** The point a layer turns about, in its own axes: a line's start, any other layer's center. */
export function turningPoint({ type, width, height }: TurnedLayer): Vector {
  return type === 'LINE' ? { x: 0, y: 0 } : { x: width / 2, y: height / 2 }
}

/** The upright box around a layer placed at `position`, turned as it is drawn. */
export function turnedLayerBox(
  layer: TurnedLayer,
  { x, y }: Vector
): ReturnType<typeof rotatedBBox> {
  const { width, height, rotation = 0 } = layer
  const pivot = turningPoint(layer)
  const halfWidth = width / 2
  const halfHeight = height / 2
  // A turn about any point is a turn about the center, whose place then moves around the point.
  const center = rotatePoint(halfWidth, halfHeight, pivot.x, pivot.y, degToRad(rotation))
  return rotatedBBox(x + center.x - halfWidth, y + center.y - halfHeight, width, height, rotation)
}
