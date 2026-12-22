import type { Editor } from '@kalka/core/editor'

import type { DragBendHandle, DragEditHandle, DragEditNode } from '#vue/shared/input/types'
import {
  hitTestEditHandle,
  hitTestEditVertex,
  isEndpoint,
  vertexReach
} from '#vue/shared/input/vector/hit-test'
import { getNodeEditState, nodeEditMethods } from '#vue/shared/input/vector/state'

/** Lights the Bézier handle under the pointer. */
export function updateNodeEditHover(editor: Editor, cx: number, cy: number) {
  const state = getNodeEditState(editor)
  if (!state) return
  const lit = state.hoveredHandleInfo
  const hit = hitTestEditHandle(editor, cx, cy)
  if (hit?.segmentIndex === lit?.segmentIndex && hit?.tangentField === lit?.tangentField) return
  state.hoveredHandleInfo = hit && {
    segmentIndex: hit.segmentIndex,
    tangentField: hit.tangentField
  }
  editor.requestRepaint()
}

/**
 * A double-click on a point of the path being edited toggles it between sharp and smooth, as in
 * Figma; returns whether the double-click was on a point.
 */
export function toggleNodeEditVertexAt(editor: Editor, cx: number, cy: number): boolean {
  const vertexIndex = hitTestEditVertex(editor, cx, cy)
  if (vertexIndex === null) return false
  const methods = nodeEditMethods(editor)
  methods.nodeEditSelectVertex?.(vertexIndex, false)
  methods.nodeEditToggleVertexSmooth?.(vertexIndex)
  methods.commitNodeEditChanges?.()
  return true
}

/** Joins the end of a path dropped on another end. */
function joinEnds({ origPositions }: DragEditNode, editor: Editor) {
  const state = getNodeEditState(editor)
  if (!state || origPositions.size !== 1) return
  const { vertices, segments } = state
  const [dragged] = origPositions.keys()
  if (!isEndpoint(dragged, segments)) return
  const { x, y } = vertices[dragged]
  const reach = vertexReach(editor)
  const other = vertices.findIndex(
    (vertex, index) =>
      index !== dragged &&
      Math.hypot(x - vertex.x, y - vertex.y) < reach &&
      isEndpoint(index, segments)
  )
  if (other !== -1) nodeEditMethods(editor).nodeEditConnectEndpoints?.(dragged, other)
}

/** Keeps what a drag did to the path; a point pressed with Cmd or Ctrl alone turns sharp. */
export function releaseNodeEdit(d: DragBendHandle | DragEditHandle | DragEditNode, editor: Editor) {
  const methods = nodeEditMethods(editor)
  editor.setSnapGuides([])
  if (d.type === 'edit-node') joinEnds(d, editor)
  else if (d.type === 'bend-handle' && d.lockedMode === null)
    methods.nodeEditZeroVertexHandles?.(d.vertexIndex)
  methods.commitNodeEditChanges?.()
}
