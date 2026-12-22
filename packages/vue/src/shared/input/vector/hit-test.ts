import type { Editor } from '@kalka/core/editor'
import { vectorHandleParts } from '@kalka/core/vector'
import type { VectorSegment } from '@kalka/scene-graph'

import {
  getNodeEditState,
  type NodeEditState,
  type TangentHandle
} from '#vue/shared/input/vector/state'

/** Screen pixels around a point of the path, and around a Bézier handle, that pick it up. */
const VERTEX_REACH = 8
const HANDLE_REACH = 6

/** Whether a point ends an open path: one segment reaches it. */
export function isEndpoint(vertexIndex: number, segments: readonly VectorSegment[]): boolean {
  const reaching = segments.filter(({ start, end }) => start === vertexIndex || end === vertexIndex)
  return reaching.length === 1
}

/** How far, in the document's coordinates, a point of the path picks up the pointer. */
export function vertexReach(editor: Editor): number {
  return VERTEX_REACH / editor.state.zoom
}

export function hitTestEditVertex(editor: Editor, cx: number, cy: number): number | null {
  const reach = vertexReach(editor)
  const index = getNodeEditState(editor)?.vertices.findIndex(
    ({ x, y }) => Math.hypot(cx - x, cy - y) < reach
  )
  return index === undefined || index < 0 ? null : index
}

/**
 * The points whose Bézier handles show: the selected ones, those of selected handles, and the
 * points at the other end of their segments.
 */
function verticesWithHandles({
  segments,
  selectedVertexIndices,
  selectedHandles
}: NodeEditState): Set<number> {
  const active = new Set(selectedVertexIndices)
  for (const id of selectedHandles) {
    const handle = vectorHandleParts(id)
    const segment = handle && segments.at(handle.segmentIndex)
    if (segment) active.add(handle.tangentField === 'tangentStart' ? segment.start : segment.end)
  }
  const shown = new Set(active)
  for (const { start, end } of segments) {
    if (active.has(start)) shown.add(end)
    if (active.has(end)) shown.add(start)
  }
  return shown
}

export function hitTestEditHandle(
  editor: Editor,
  cx: number,
  cy: number
): (TangentHandle & { vertexIndex: number }) | null {
  const state = getNodeEditState(editor)
  if (!state) return null
  const reach = HANDLE_REACH / editor.state.zoom
  const shown = verticesWithHandles(state)
  for (const [segmentIndex, segment] of state.segments.entries()) {
    for (const tangentField of ['tangentStart', 'tangentEnd'] as const) {
      const vertexIndex = tangentField === 'tangentStart' ? segment.start : segment.end
      const { x, y } = segment[tangentField]
      // A tangent of no length is a sharp corner, which draws no handle.
      if ((x === 0 && y === 0) || !shown.has(vertexIndex)) continue
      const vertex = state.vertices[vertexIndex]
      if (Math.hypot(cx - vertex.x - x, cy - vertex.y - y) < reach)
        return { segmentIndex, tangentField, vertexIndex }
    }
  }
  return null
}
