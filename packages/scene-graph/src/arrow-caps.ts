import type { Vector } from './primitives'
import type { Stroke, StrokeCap, VectorNetwork, VectorVertex } from './types'

export type ArrowCapKind = 'ARROW_LINES' | 'ARROW_EQUILATERAL'

/** The tip of an arrow head and where it points, in radians, away from its path. */
export interface ArrowTip extends Vector {
  angle: number
}

export interface ArrowEndpoint extends ArrowTip {
  cap: ArrowCapKind
}

export interface ArrowWing {
  from: Vector
  to: Vector
}

export interface LineEndCaps {
  start: StrokeCap
  end: StrokeCap
}

/** The side of an arrow head for a stroke one pixel wide, as Figma draws it. */
const HEAD_SIDE = 4
/** The angle between the shaft and each side of the head. */
const HALF_HEAD_ANGLE = Math.PI / 6
/** A handle shorter than this gives no direction. */
const SHORT_HANDLE = 0.001

export function isArrowCap(cap: string | undefined): cap is ArrowCapKind {
  return cap === 'ARROW_LINES' || cap === 'ARROW_EQUILATERAL'
}

function vertexCap({ strokeCap }: VectorVertex, fallback: StrokeCap): StrokeCap {
  return (strokeCap as StrokeCap | undefined) ?? fallback
}

/**
 * How far an arrow head can reach past its path: a whole side from the tip, plus half the stroke
 * that draws it. Culling, caches and exports leave this much room. A cap set on a single point of
 * the network counts for every stroke.
 */
export function arrowCapOverflow(
  strokes: Stroke[] = [],
  fallbackCap?: StrokeCap,
  network?: VectorNetwork | null
): number {
  const hasArrowPoint = network?.vertices.some(({ strokeCap }) => isArrowCap(strokeCap)) ?? false
  const weights = strokes
    .filter(({ visible, cap }) => visible && (hasArrowPoint || isArrowCap(cap ?? fallbackCap)))
    .map(({ weight }) => (HEAD_SIDE + 0.5) * weight)
  return Math.max(0, ...weights)
}

/** How many segment ends meet at each vertex. */
function meetingEnds({ vertices, segments }: VectorNetwork): number[] {
  const counts = vertices.map(() => 0)
  for (const { start, end } of segments) {
    counts[start]++
    counts[end]++
  }
  return counts
}

/**
 * The arrow heads at the open ends of a path. Each follows the handle of its end, or the straight
 * line from the segment's other end when it has none.
 */
export function collectArrowEndpoints(
  network: VectorNetwork,
  fallbackCap: StrokeCap
): ArrowEndpoint[] {
  const { vertices, segments } = network
  const counts = meetingEnds(network)
  const heads: ArrowEndpoint[] = []

  const addHead = (tipIndex: number, handle: Vector, otherIndex: number) => {
    const tip = vertices[tipIndex]
    if (counts[tipIndex] !== 1) return
    const cap = vertexCap(tip, fallbackCap)
    if (!isArrowCap(cap)) return
    const hasHandle = Math.max(Math.abs(handle.x), Math.abs(handle.y)) > SHORT_HANDLE
    const from = hasHandle ? { x: tip.x + handle.x, y: tip.y + handle.y } : vertices[otherIndex]
    const dx = tip.x - from.x
    const dy = tip.y - from.y
    if (dx !== 0 || dy !== 0) heads.push({ x: tip.x, y: tip.y, angle: Math.atan2(dy, dx), cap })
  }

  for (const { start, end, tangentStart, tangentEnd } of segments) {
    addHead(start, tangentStart, end)
    addHead(end, tangentEnd, start)
  }
  return heads
}

/** The corners of a filled head: its tip on the end of the path, then the two behind it. */
export function equilateralArrowPoints(
  { x, y, angle }: ArrowTip,
  weight: number
): [Vector, Vector, Vector] {
  const halfSide = (HEAD_SIDE / 2) * weight
  const length = halfSide * Math.sqrt(3)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const back = { x: x - length * cos, y: y - length * sin }
  return [
    { x, y },
    { x: back.x + halfSide * sin, y: back.y - halfSide * cos },
    { x: back.x - halfSide * sin, y: back.y + halfSide * cos }
  ]
}

/** The two strokes of an open head, both from its tip. */
export function arrowLinesSegments(
  { x, y, angle }: ArrowTip,
  weight: number
): [ArrowWing, ArrowWing] {
  const side = HEAD_SIDE * weight
  const backwards = angle + Math.PI
  const wing = (direction: number): ArrowWing => ({
    from: { x, y },
    to: { x: x + side * Math.cos(direction), y: y + side * Math.sin(direction) }
  })
  return [wing(backwards - HALF_HEAD_ANGLE), wing(backwards + HALF_HEAD_ANGLE)]
}

/**
 * The vertices where a single open path stops, in the order of the network, or null for any other
 * shape.
 */
export function openPathEnds(network: VectorNetwork): [number, number] | null {
  const ends = [...meetingEnds(network).entries()].filter(([, count]) => count === 1)
  return ends.length === 2 ? [ends[0][0], ends[1][0]] : null
}

/**
 * The caps at both ends of a line. The Arrow tool gives a line a network of its two ends, with a
 * cap of their own, to draw a head on the last one alone.
 */
export function lineEndCaps(cap: StrokeCap, network?: VectorNetwork | null): LineEndCaps {
  const ends = network && openPathEnds(network)
  if (!ends) return { start: cap, end: cap }
  const [start, end] = ends.map((index) => vertexCap(network.vertices[index], cap))
  return { start, end }
}

/** The arrow heads of a line, which runs from its own origin to its opposite corner. */
export function lineArrowEndpoints(
  width: number,
  height: number,
  cap: StrokeCap,
  network?: VectorNetwork | null
): ArrowEndpoint[] {
  if (width === 0 && height === 0) return []
  const { start, end } = lineEndCaps(cap, network)
  const heads: ArrowEndpoint[] = []
  if (isArrowCap(start)) {
    heads.push({ x: 0, y: 0, angle: Math.atan2(-height, -width), cap: start })
  }
  if (isArrowCap(end)) {
    heads.push({ x: width, y: height, angle: Math.atan2(height, width), cap: end })
  }
  return heads
}

/** The network that a line keeps only to end differently on each side. */
export function lineEndNetwork(
  width: number,
  height: number,
  { start, end }: Partial<LineEndCaps> = {}
): VectorNetwork {
  const still = () => ({ x: 0, y: 0 })
  return {
    vertices: [
      { x: 0, y: 0, ...(start && { strokeCap: start }) },
      { x: width, y: height, ...(end && { strokeCap: end }) }
    ],
    segments: [{ start: 0, end: 1, tangentStart: still(), tangentEnd: still() }],
    regions: []
  }
}
