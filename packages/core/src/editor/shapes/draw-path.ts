import type { NodeType, SceneNode, Stroke, VectorNetwork } from '@kalka/scene-graph'

import { BLACK } from '#core/constants'
import { computeAccurateBounds } from '#core/vector'

export type CreateShape = (
  type: NodeType,
  x: number,
  y: number,
  width: number,
  height: number,
  parentId?: string,
  name?: string,
  extra?: Partial<SceneNode>
) => string

/** What the pen and the pencil draw with. */
export const DRAWN_STROKE: Stroke = {
  type: 'SOLID',
  color: BLACK,
  opacity: 1,
  visible: true,
  weight: 2,
  align: 'CENTER'
}

/** Makes a vector layer of a path drawn on the page, as large as the path. */
export function createDrawnPath(
  createShape: CreateShape,
  path: VectorNetwork,
  look: Pick<SceneNode, 'fills' | 'strokes'>
): string {
  const { x, y, width, height } = computeAccurateBounds(path)
  const vertices = path.vertices.map((point) => ({ ...point, x: point.x - x, y: point.y - y }))
  const vectorNetwork = structuredClone({ ...path, vertices })
  return createShape('VECTOR', x, y, width, height, undefined, 'Vector', {
    ...structuredClone(look),
    vectorNetwork
  })
}
