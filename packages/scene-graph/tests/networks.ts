import type { Vector } from '#scene-graph/primitives'
import type { StrokeCap, VectorNetwork, VectorSegment } from '#scene-graph/types'

const NO_HANDLE: Vector = { x: 0, y: 0 }

/** A segment between two vertices, straight unless its handles are given. */
export function segment(
  start: number,
  end: number,
  tangentStart = NO_HANDLE,
  tangentEnd = NO_HANDLE
): VectorSegment {
  return { start, end, tangentStart, tangentEnd }
}

/** Points joined one to the next, each with a cap of its own if it has one. */
export function openPath(
  ...points: Array<[x: number, y: number, strokeCap?: StrokeCap]>
): VectorNetwork {
  return {
    vertices: points.map(([x, y, strokeCap]) => (strokeCap ? { x, y, strokeCap } : { x, y })),
    segments: points.slice(1).map((_, index) => segment(index, index + 1)),
    regions: []
  }
}

/** The same path with its end joined to its start, and filled. */
export function filled(path: VectorNetwork): VectorNetwork {
  const segments = [...path.segments, segment(path.segments.length, 0)]
  const loop = segments.map((_, index) => index)
  return { ...path, segments, regions: [{ windingRule: 'NONZERO', loops: [loop] }] }
}
