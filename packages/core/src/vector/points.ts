import type { VectorNetwork, VectorSegment } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { pointOnCubic, splitCubicAt } from './curve'
import { remapRegions, splitInRegions } from './regions'
import { isLineSegment, segmentToAbsolute, type NetworkNearestResult } from './segment'

/** How far the healed curve may pass from the removed point, as a share of the path's length. */
const HEAL_TOLERANCE = 0.05
const NO_LENGTH = 1e-6

function noHandle(): Vector {
  return { x: 0, y: 0 }
}

function offset(from: Vector, to: Vector): Vector {
  return { x: to.x - from.x, y: to.y - from.y }
}

function scaled({ x, y }: Vector, by: number): Vector {
  return { x: x * by, y: y * by }
}

function touches({ start, end }: VectorSegment, vertex: number): boolean {
  return start === vertex || end === vertex
}

/** Adds a point on a segment at `t`, which keeps the drawn shape. */
export function splitSegmentAt(
  network: VectorNetwork,
  { segmentIndex, t }: Pick<NetworkNearestResult, 'segmentIndex' | 't'>
): { network: VectorNetwork; newVertexIndex: number } {
  const segment = network.segments[segmentIndex]
  const curve = segmentToAbsolute(network, segmentIndex)
  const { p0, p3 } = curve
  const line = isLineSegment(segment)
  const { left, right } = splitCubicAt(curve, t)
  const cut = line ? { x: p0.x + t * (p3.x - p0.x), y: p0.y + t * (p3.y - p0.y) } : left.p3

  const newVertexIndex = network.vertices.length
  const before: VectorSegment = {
    start: segment.start,
    end: newVertexIndex,
    tangentStart: line ? noHandle() : offset(p0, left.cp1),
    tangentEnd: line ? noHandle() : offset(cut, left.cp2)
  }
  const after: VectorSegment = {
    start: newVertexIndex,
    end: segment.end,
    tangentStart: line ? noHandle() : offset(cut, right.cp1),
    tangentEnd: line ? noHandle() : offset(p3, right.cp2)
  }
  return {
    network: {
      vertices: [
        ...network.vertices,
        { x: cut.x, y: cut.y, handleMirroring: line ? 'NONE' : 'ANGLE_AND_LENGTH' }
      ],
      segments: [...network.segments.with(segmentIndex, before), after],
      regions: splitInRegions(network, segmentIndex, [segmentIndex, network.segments.length])
    },
    newVertexIndex
  }
}

/** A segment seen from one of its points: the point across, and the handle there. */
function farEnd(segment: VectorSegment, vertex: number): { vertex: number; handle: Vector } {
  return segment.start === vertex
    ? { vertex: segment.end, handle: segment.tangentEnd }
    : { vertex: segment.start, handle: segment.tangentStart }
}

/**
 * Handles of the one curve from `from` to `to` that replaces two meeting at `removed`, a share `t`
 * of the way along. The outer handles grown to the new length are kept if the curve still passes
 * near the point; otherwise they are sized so that it goes through it.
 */
function healedHandles(
  from: Vector,
  removed: Vector,
  to: Vector,
  fromHandle: Vector,
  toHandle: Vector
): Pick<VectorSegment, 'tangentStart' | 'tangentEnd'> {
  const before = Math.hypot(removed.x - from.x, removed.y - from.y)
  const length = before + Math.hypot(to.x - removed.x, to.y - removed.y)
  const t = length > NO_LENGTH ? before / length : 0.5
  const rest = 1 - t

  const grown = {
    tangentStart: scaled(fromHandle, rest > NO_LENGTH ? 1 / rest : 1),
    tangentEnd: scaled(toHandle, t > NO_LENGTH ? 1 / t : 1)
  }
  const passing = pointOnCubic(
    {
      p0: from,
      cp1: { x: from.x + grown.tangentStart.x, y: from.y + grown.tangentStart.y },
      cp2: { x: to.x + grown.tangentEnd.x, y: to.y + grown.tangentEnd.y },
      p3: to
    },
    t
  )
  const miss = Math.hypot(passing.x - removed.x, passing.y - removed.y)
  if (miss < length * HEAL_TOLERANCE) return grown
  return handlesThrough(from, removed, to, fromHandle, toHandle, t)
}

/** Sizes the two handles, keeping their directions, so that the curve is at `through` at `t`. */
function handlesThrough(
  from: Vector,
  through: Vector,
  to: Vector,
  fromHandle: Vector,
  toHandle: Vector,
  t: number
): Pick<VectorSegment, 'tangentStart' | 'tangentEnd'> {
  const rest = 1 - t
  const first = 3 * rest * rest * t
  const second = 3 * rest * t * t
  // What the handles must add to the curve that has none.
  const startShare = rest * rest * rest + first
  const endShare = t * t * t + second
  const missing = {
    x: through.x - startShare * from.x - endShare * to.x,
    y: through.y - startShare * from.y - endShare * to.y
  }

  const spread =
    first * fromHandle.x * second * toHandle.y - first * fromHandle.y * second * toHandle.x
  if (Math.abs(spread) > 1e-9) {
    const byStart = (missing.x * second * toHandle.y - missing.y * second * toHandle.x) / spread
    const byEnd = (first * fromHandle.x * missing.y - first * fromHandle.y * missing.x) / spread
    return { tangentStart: scaled(fromHandle, byStart), tangentEnd: scaled(toHandle, byEnd) }
  }

  // Parallel handles can't reach every point: aim both at it and size them alike.
  const aimStart = offset(from, through)
  const aimEnd = offset(to, through)
  const reach = {
    x: first * aimStart.x + second * aimEnd.x,
    y: first * aimStart.y + second * aimEnd.y
  }
  const axis = Math.abs(reach.x) > Math.abs(reach.y) ? 'x' : 'y'
  const size = reach[axis] === 0 ? 1 : missing[axis] / reach[axis]
  return { tangentStart: scaled(aimStart, size), tangentEnd: scaled(aimEnd, size) }
}

/** The curve that replaces the two segments meeting at a point, between their far points. */
function healedSegment(
  { vertices }: VectorNetwork,
  vertex: number,
  first: VectorSegment,
  second: VectorSegment
): VectorSegment {
  const from = farEnd(first, vertex)
  const to = farEnd(second, vertex)
  return {
    start: from.vertex,
    end: to.vertex,
    ...healedHandles(
      vertices[from.vertex],
      vertices[vertex],
      vertices[to.vertex],
      from.handle,
      to.handle
    )
  }
}

/** Points after a removed one move down by one. */
function renumbered(segment: VectorSegment, removed: number): VectorSegment {
  const shift = (vertex: number) => (vertex > removed ? vertex - 1 : vertex)
  return { ...segment, start: shift(segment.start), end: shift(segment.end) }
}

/**
 * Takes a point out of the path. Where two segments met there, one curve that keeps the shape as
 * near as it can takes their place; otherwise the point's segments go with it. Null for the last
 * point, which can't be taken out.
 */
export function removeVertex(network: VectorNetwork, vertexIndex: number): VectorNetwork | null {
  if (network.vertices.length <= 1) return null
  const around = network.segments.filter((segment) => touches(segment, vertexIndex))
  const healed =
    around.length === 2 ? healedSegment(network, vertexIndex, around[0], around[1]) : null

  const segments: VectorSegment[] = []
  const newIndexes = new Map<number, number>()
  let healedIndex: number | null = null
  for (const [index, segment] of network.segments.entries()) {
    if (!touches(segment, vertexIndex)) {
      newIndexes.set(index, segments.length)
      const { start, end, tangentStart, tangentEnd } = renumbered(segment, vertexIndex)
      segments.push({
        start,
        end,
        tangentStart: { ...tangentStart },
        tangentEnd: { ...tangentEnd }
      })
    } else if (healed) {
      // The new curve sits where the first of the two segments was.
      healedIndex ??= segments.push(renumbered(healed, vertexIndex)) - 1
      newIndexes.set(index, healedIndex)
    }
  }
  return {
    vertices: network.vertices.toSpliced(vertexIndex, 1),
    segments,
    regions: remapRegions(network.regions, newIndexes)
  }
}

/**
 * Deletes a point with every segment that touches it, which opens the path there and unfills it.
 * Null for the last point, which would leave nothing.
 */
export function deleteVertex(network: VectorNetwork, vertexIndex: number): VectorNetwork | null {
  if (network.vertices.length <= 1) return null
  return {
    vertices: network.vertices.toSpliced(vertexIndex, 1),
    segments: network.segments
      .filter((segment) => !touches(segment, vertexIndex))
      .map((segment) => renumbered(segment, vertexIndex)),
    regions: []
  }
}

/**
 * Cuts the path at a point: the segments that leave it get their own copy of the point, and both
 * sides end sharp there. A point that segments only reach, or only leave, has nothing to cut.
 */
export function breakAtVertex(network: VectorNetwork, vertexIndex: number): VectorNetwork {
  const arrives = ({ end }: VectorSegment) => end === vertexIndex
  const leaves = (segment: VectorSegment) => segment.start === vertexIndex && !arrives(segment)
  if (!network.segments.some(arrives) || !network.segments.some(leaves)) return network

  const copy = network.vertices.length
  return {
    vertices: [...network.vertices, { ...network.vertices[vertexIndex] }],
    segments: network.segments.map((segment) => {
      if (arrives(segment)) return { ...segment, tangentEnd: noHandle() }
      if (leaves(segment)) return { ...segment, start: copy, tangentStart: noHandle() }
      return { ...segment }
    }),
    regions: []
  }
}
