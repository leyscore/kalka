import type { Path } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'
import { copyFills, copyStrokes } from '@kalka/scene-graph/copy'

import { baseShapePath, makeBooleanOperationPath, nodePathTransform } from './boolean'
import type { Studio } from './drawing'
import { strokesAsFills, vectorFromPath, type VectorFlattenProps } from './flatten'
import type { SkiaRenderer } from './renderer'

export type OffsetPathProps = VectorFlattenProps & Pick<SceneNode, 'strokes'>

export type OffsetPathJoin = 'MITER' | 'ROUND' | 'BEVEL'

export interface OffsetPathOptions {
  /** How far out the new path runs, in pixels; negative runs inside. */
  offset: number
  join: OffsetPathJoin
  /** How far a mitred corner may reach, as a multiple of the offset. */
  miterLimit?: number
}

const OFFSET_TYPES = new Set<SceneNode['type']>([
  'VECTOR',
  'RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'LINE',
  'BOOLEAN_OPERATION'
])

/** Layers Offset path accepts: every shape and vector, not containers or text. */
export function canOffsetNode({ type }: SceneNode): boolean {
  return OFFSET_TYPES.has(type)
}

/** Whether a layer's shape encloses an area, or is an open path that only has a stroke. */
function isClosedShape({ type, vectorNetwork }: SceneNode): boolean {
  return type !== 'VECTOR' || (vectorNetwork !== null && vectorNetwork.regions.length > 0)
}

/** The band an offset adds around `shape` or takes from it, half of it on either side. */
function offsetBand(
  { ck: { StrokeJoin, StrokeCap } }: SkiaRenderer,
  shape: Path,
  { offset, join, miterLimit = 4 }: OffsetPathOptions
): Path | null {
  const joins = { MITER: StrokeJoin.Miter, ROUND: StrokeJoin.Round, BEVEL: StrokeJoin.Bevel }
  return shape.makeStroked({
    width: Math.abs(offset) * 2,
    join: joins[join],
    cap: StrokeCap.Round,
    miter_limit: miterLimit
  })
}

/**
 * Figma's Offset path: a new path that runs at a fixed distance outside the layer's shape, or
 * inside it for a negative offset, with its corners mitred, rounded or bevelled. An open path
 * becomes the closed outline that surrounds it. The result is in the layer's parent frame.
 */
export function offsetNodeToVectorProps(
  studio: Studio,
  node: SceneNode,
  options: OffsetPathOptions
): OffsetPathProps | null {
  if (!canOffsetNode(node) || options.offset === 0) return null
  const { r } = studio
  const { Path: paths, PathOp } = r.ck
  const boolean = node.type === 'BOOLEAN_OPERATION'
  const shape = boolean ? makeBooleanOperationPath(studio, node) : baseShapePath(r, node)
  if (!shape) return null
  const closed = isClosedShape(node)
  const band = offsetBand(r, shape, options)
  const operation = options.offset > 0 ? PathOp.Union : PathOp.Difference
  const result = band && closed ? paths.MakeFromOp(shape, band, operation) : band?.copy()
  band?.delete()
  shape.delete()
  if (!result) return null

  const placed = new r.ck.PathBuilder()
  placed.addPath(result, nodePathTransform(r, node))
  result.delete()
  const vector = vectorFromPath(r, placed)
  if (!vector) return null
  // An open path's outline is filled with its stroke, as Outline stroke does.
  const paints = closed
    ? { fills: copyFills(node.fills), strokes: copyStrokes(node.strokes) }
    : { fills: strokesAsFills(node.strokes.filter(({ visible }) => visible)), strokes: [] }
  return { name: node.name, ...vector, ...paints }
}
