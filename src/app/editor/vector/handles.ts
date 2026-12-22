import type { VectorNetwork, VectorVertex } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { HandleInfo } from './types'

/** A handle or an arm shorter than this points nowhere. */
const NO_LENGTH = 1e-6
/** How far a new smooth handle reaches, as a share of the distance to its neighbours. */
const SMOOTH_HANDLE_SHARE = 1 / 3

const scaled = ({ x, y }: Vector, by: number): Vector => ({ x: x * by, y: y * by })
const from = (origin: Vector, to: Vector): Vector => ({ x: to.x - origin.x, y: to.y - origin.y })
const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y

function unit(vector: Vector): Vector | null {
  const length = Math.hypot(vector.x, vector.y)
  return length > NO_LENGTH ? { x: vector.x / length, y: vector.y / length } : null
}

/** The way a handle points, or its segment's far point when the segment leaves straight. */
function handleDirection(network: VectorNetwork, origin: Vector, handle: HandleInfo) {
  const tangent = network.segments[handle.segmentIndex][handle.tangentField]
  return unit(tangent) ?? unit(from(origin, network.vertices[handle.neighborIndex]))
}

/**
 * A dragged handle held in line with the one across its point: of the point's other handles, the
 * one that points the most away from it. Null when no other handle gives a direction.
 */
export function alignedWithOpposite(
  network: VectorNetwork,
  origin: Vector,
  dragged: HandleInfo,
  handles: readonly HandleInfo[],
  tangent: Vector
): Vector | null {
  const others = handles.filter((handle) => handle !== dragged)
  if (others.length === 0) return null
  const current = handleDirection(network, origin, dragged)
  let across = handleDirection(network, origin, others[0])
  if (current) {
    let least = Infinity
    for (const other of others) {
      const direction = handleDirection(network, origin, other)
      const alignment = direction ? dot(current, direction) : Infinity
      if (alignment >= least) continue
      least = alignment
      across = direction
    }
  }
  if (!across) return null
  const way = scaled(across, -1)
  return scaled(way, Math.max(0, dot(tangent, way)))
}

/**
 * The tangents that make a sharp vertex smooth, as Figma does when a point is double-clicked: on
 * a vertex between two others both handles lie along the line joining its neighbours, mirrored
 * in angle and length; at an end of the path or a junction each handle points at its neighbour.
 */
export function smoothVertexTangents(
  vertices: readonly Vector[],
  vertexIndex: number,
  handles: readonly HandleInfo[]
): { tangents: Vector[]; mirroring: VectorVertex['handleMirroring'] } {
  const arms = handles.map(({ neighborIndex }) =>
    from(vertices[vertexIndex], vertices[neighborIndex])
  )
  if (arms.length === 2) {
    const [a, b] = arms
    // From the first neighbour to the second; for a hairpin, square to the arm.
    const along = unit(from(a, b)) ?? unit({ x: -a.y, y: a.x })
    if (along) {
      const reach = ((Math.hypot(a.x, a.y) + Math.hypot(b.x, b.y)) / 2) * SMOOTH_HANDLE_SHARE
      const tangents = [scaled(along, -reach), scaled(along, reach)]
      return { tangents, mirroring: 'ANGLE_AND_LENGTH' }
    }
  }
  return { tangents: arms.map((arm) => scaled(arm, SMOOTH_HANDLE_SHARE)), mirroring: 'NONE' }
}
