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

/** What was done to an open path, and what is picked on it. */
interface PathActivity {
  /** Shapes that undo goes back to while the path is open, and redo after it. */
  history: VectorNetwork[]
  future: VectorNetwork[]
  /** The shape the last undo or redo showed. Once the path differs, `future` no longer applies. */
  futureBaseline?: VectorNetwork | null
  selectedHandles: Set<number>
  selectedVertexIndices: Set<number>
  hoveredHandleInfo: Omit<HandleInfo, 'neighborIndex'> | null
  draggedHandleInfo: { vertexIndex: number; segmentIndex: number; handleType: TangentField } | null
}

/** A path as it opens. */
export const untouched = (): PathActivity => ({
  history: [],
  future: [],
  selectedHandles: new Set(),
  selectedVertexIndices: new Set(),
  hoveredHandleInfo: null,
  draggedHandleInfo: null
})

/**
 * The path being edited. Its own points, segments and regions are the shape on the canvas, in
 * page coordinates; the layer takes them on commit.
 */
export interface NodeEditState extends VectorNetwork, PathActivity {
  nodeId: string
  /** The layer's network and box as last committed, which leaving without keeping puts back. */
  origNetwork: VectorNetwork
  origBounds: Rect
  /** The same shape in page coordinates; a commit that finds it unchanged does nothing. */
  origAbsNetwork: VectorNetwork
}

export type VectorEditState = EditorState & { nodeEditState: NodeEditState | null }
