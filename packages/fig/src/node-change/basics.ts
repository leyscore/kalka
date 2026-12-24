import type { NodeType, SceneNode } from '@kalka/scene-graph'
import { getNodeLocalMatrix } from '@kalka/scene-graph/coordinate'
import type { Matrix } from '@kalka/scene-graph/primitives'

/** The types records name otherwise. Groups and component sets are frames that say so in a field. */
const RECORD_TYPES: Partial<Record<NodeType, string>> = {
  POLYGON: 'REGULAR_POLYGON',
  COMPONENT: 'SYMBOL',
  GROUP: 'FRAME',
  COMPONENT_SET: 'FRAME',
  // Pages have records of their own; one that comes as a layer is written as a plain shape.
  CANVAS: 'RECTANGLE'
}

export function mapToFigmaType(type: NodeType): string {
  return RECORD_TYPES[type] ?? type
}

/** A layer's place as Figma writes it: the matrix the canvas draws the layer with. */
export function computeExportTransform(node: SceneNode): Matrix {
  const [m00, m01, m02, m10, m11, m12] = getNodeLocalMatrix(node)
  return { m00, m01, m02, m10, m11, m12 }
}
