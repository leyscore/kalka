import type { EditorState } from '@kalka/core/editor'
import type { VectorNetwork } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

export type TangentField = 'tangentStart' | 'tangentEnd'

/** A handle at a point, by its end of a segment, and the point at the other end. */
export interface HandleInfo {
  segmentIndex: number
  tangentField: TangentField
  neighborIndex: number
}

/**
 * The path being edited. Its own points, segments and regions are the shape on the canvas, in
 * page coordinates; the layer takes them on commit.
 */
export interface NodeEditState extends VectorNetwork {
  nodeId: string
  /** The layer's network and box as last committed, which leaving without keeping puts back. */
  origNetwork: VectorNetwork
  origBounds: Rect
  /** The same shape in page coordinates; a commit that finds it unchanged does nothing. */
  origAbsNetwork: VectorNetwork
  /** Shapes that undo and redo go through while the path is open. */
  history: VectorNetwork[]
  future: VectorNetwork[]
  /** The shape the last undo or redo showed. Once the path differs, `future` no longer applies. */
  futureBaseline?: VectorNetwork | null
  selectedVertexIndices: Set<number>
  selectedHandles: Set<number>
  draggedHandleInfo: {
    vertexIndex: number
    handleType: TangentField
    segmentIndex: number
  } | null
  hoveredHandleInfo: Omit<HandleInfo, 'neighborIndex'> | null
}

export type VectorEditState = EditorState & { nodeEditState: NodeEditState | null }
