import type { Editor } from '@kalka/core/editor'
import type { VectorSegment, VectorVertex } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

/** Which end of a segment a Bézier handle bends. */
export type TangentField = 'tangentStart' | 'tangentEnd'

/** A Bézier handle of the path being edited: the end of a segment it bends. */
export interface TangentHandle {
  segmentIndex: number
  tangentField: TangentField
}

/** The path being edited, in the document's coordinates, with what is selected on it. */
export interface NodeEditState {
  nodeId: string
  vertices: VectorVertex[]
  segments: VectorSegment[]
  selectedVertexIndices: Set<number>
  selectedHandles: Set<number>
  hoveredHandleInfo: TangentHandle | null
}

export function getNodeEditState(editor: Editor): NodeEditState | null {
  return (editor.state.nodeEditState as NodeEditState | null | undefined) ?? null
}

/** What an editor that edits paths can do; one that only shows documents has none of it. */
type NodeEditMethods = Partial<{
  enterNodeEditMode: (nodeId: string) => void
  exitNodeEditMode: (commit: boolean) => void
  nodeEditSelectVertex: (vertexIndex: number, addToSelection: boolean) => void
  nodeEditAddVertex: (cx: number, cy: number) => void
  nodeEditRemoveVertex: (vertexIndex: number) => void
  nodeEditConnectEndpoints: (a: number, b: number) => void
  nodeEditToggleVertexSmooth: (vertexIndex: number) => void
  nodeEditZeroVertexHandles: (vertexIndex: number) => void
  nodeEditSetHandle: (
    segmentIndex: number,
    tangentField: TangentField,
    tangent: Vector,
    options?: { breakMirroring?: boolean; continuous?: boolean; lockDirection?: boolean }
  ) => void
  nodeEditBendHandle: (
    vertexIndex: number,
    dx: number,
    dy: number,
    independent: boolean,
    targetSegmentIndex: number | null,
    targetTangentField: TangentField | null
  ) => void
  nodeEditPushHistory: () => void
  nodeEditCancelDrag: () => void
  commitNodeEditChanges: () => void
  penResumeFromEndpoint: (nodeId: string, endpointVertexIndex: number) => void
}>

export function nodeEditMethods(editor: Editor): NodeEditMethods {
  return editor as Editor & NodeEditMethods
}
