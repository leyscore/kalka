import type { VectorNetwork, VectorSegment, VectorVertex } from '@kalka/core'
import type { GeometryPath, Vector } from '@kalka/scene-graph'

const STRAIGHT: Vector = { x: 0, y: 0 }

export const vectorVertex = (x: number, y: number): VectorVertex => ({
  x,
  y,
  handleMirroring: 'NONE'
})

/** An edge from one vertex to another, straight unless it is given handles. */
export const vectorSegment = (
  start: number,
  end: number,
  tangentStart = STRAIGHT,
  tangentEnd = STRAIGHT
): VectorSegment => ({ start, end, tangentStart, tangentEnd })

export const vectorNetwork = (
  vertices: VectorVertex[],
  segments: VectorSegment[],
  regions: VectorNetwork['regions'] = []
): VectorNetwork => ({ vertices, segments, regions })

/** Straight edges through these points, filled when they come back to the first one. */
export function outline(points: [x: number, y: number][], closed = false): VectorNetwork {
  const edges = closed ? points.length : points.length - 1
  const loop = Array.from({ length: edges }, (_, index) => index)
  return vectorNetwork(
    points.map(([x, y]) => vectorVertex(x, y)),
    loop.map((index) => vectorSegment(index, (index + 1) % points.length)),
    closed ? [{ windingRule: 'NONZERO', loops: [loop] }] : []
  )
}

const corners: [number, number][] = [
  [0, 0],
  [100, 0],
  [50, 100]
]

export const lineNetwork = () => outline([corners[0], [100, 50]])
export const triangleNetwork = () => outline(corners, true)

/**
 * The shape between closed loops of corners, as files keep it: a command byte before each corner,
 * 1 to go there and 2 to draw a line to it, and 0 to close a loop.
 */
export function savedOutline(
  windingRule: GeometryPath['windingRule'],
  ...loops: (readonly (readonly [x: number, y: number])[])[]
): GeometryPath {
  const bytes = loops.flatMap((loop) => [
    ...loop.flatMap((corner, index) => [
      index === 0 ? 1 : 2,
      ...new Uint8Array(new Float32Array(corner).buffer)
    ]),
    0
  ])
  return { windingRule, commandsBlob: Uint8Array.from(bytes) }
}
