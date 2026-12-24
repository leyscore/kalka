import type { VectorNetwork, VectorVertex } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

export type VectorHandleField = 'tangentStart' | 'tangentEnd'

interface HandlePlace {
  segmentIndex: number
  tangentField: VectorHandleField
}

const FIELDS = ['tangentStart', 'tangentEnd'] as const

/** One number per handle of a path, which a selection can hold: two in a row for each segment. */
export function vectorHandleId(segmentIndex: number, tangentField: VectorHandleField): number {
  return segmentIndex * FIELDS.length + FIELDS.indexOf(tangentField)
}

export function vectorHandleParts(handleId: number): HandlePlace | null {
  if (!Number.isSafeInteger(handleId) || handleId < 0) return null
  const side = handleId % FIELDS.length
  return { segmentIndex: (handleId - side) / FIELDS.length, tangentField: FIELDS[side] }
}

/**
 * What the handle across a point becomes when one is dragged, or null when the point leaves it
 * free. A point that mirrors angles alone lets it keep its length, once it has one.
 */
export function mirrorHandle(
  handle: Vector,
  mode: NonNullable<VectorVertex['handleMirroring']>,
  across?: Vector
): Vector | null {
  if (mode === 'NONE') return null
  if (mode === 'ANGLE_AND_LENGTH') return { x: -handle.x, y: -handle.y }
  const length = Math.hypot(handle.x, handle.y)
  if (length < 1e-9) return { x: 0, y: 0 }
  const scale = (across ? Math.hypot(across.x, across.y) : length) / length
  return { x: -handle.x * scale, y: -handle.y * scale }
}

/** Every handle at a point, each with the point at the other end of its segment. */
export function findAllHandles(
  network: VectorNetwork,
  vertexIndex: number
): Array<HandlePlace & { neighborIndex: number }> {
  return network.segments.flatMap(({ start, end }, segmentIndex) => [
    ...(start === vertexIndex
      ? [{ segmentIndex, tangentField: FIELDS[0], neighborIndex: end }]
      : []),
    ...(end === vertexIndex
      ? [{ segmentIndex, tangentField: FIELDS[1], neighborIndex: start }]
      : [])
  ])
}

/** Among the handles at a point, the first that bends another segment than `dragged` does. */
export const findOppositeHandle = (
  network: VectorNetwork,
  at: { vertexIndex: number; dragged: number }
): HandlePlace | undefined =>
  findAllHandles(network, at.vertexIndex).find(({ segmentIndex }) => segmentIndex !== at.dragged)
