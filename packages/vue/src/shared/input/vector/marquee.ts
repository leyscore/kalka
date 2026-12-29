import type { Editor } from '@kalka/core/editor'
import { vectorHandleParts } from '@kalka/core/vector'

import { marqueeRect, startsDrag } from '#vue/shared/input/press'
import type { DragPathMarquee } from '#vue/shared/input/types'
import {
  getNodeEditState,
  nodeEditMethods,
  type NodeEditState
} from '#vue/shared/input/vector/state'

/** The path the box was started on, unless it closed since, as when its layer is deleted. */
function markedPath(d: DragPathMarquee, editor: Editor): NodeEditState | null {
  const state = getNodeEditState(editor)
  return state?.nodeId === d.nodeId ? state : null
}

export function startPathMarquee(
  { nodeId, selectedVertexIndices, selectedHandles }: NodeEditState,
  cx: number,
  cy: number,
  adds: boolean
): DragPathMarquee {
  return {
    type: 'path-marquee',
    nodeId,
    start: { x: cx, y: cy },
    points: new Set(selectedVertexIndices),
    handles: new Set(selectedHandles),
    adds,
    dragging: false
  }
}

/** Selects the points inside the box or on its edge; with Shift, besides those of the press. */
export function movePathMarquee(d: DragPathMarquee, cx: number, cy: number, editor: Editor) {
  const state = markedPath(d, editor)
  if (!state) {
    editor.setMarquee(null)
    return
  }
  const { start, points, adds } = d
  const { zoom } = editor.state
  d.dragging ||= startsDrag((cx - start.x) * zoom, (cy - start.y) * zoom)
  if (!d.dragging) return

  // Compared with the pointer itself: a width added back to an edge can miss a point on it.
  const [left, right] = [Math.min(start.x, cx), Math.max(start.x, cx)]
  const [top, bottom] = [Math.min(start.y, cy), Math.max(start.y, cy)]
  const taken = new Set<number>()
  for (const [index, { x, y }] of state.vertices.entries()) {
    const isInside = x >= left && x <= right && y >= top && y <= bottom
    if (isInside || (adds && points.has(index))) taken.add(index)
  }
  state.selectedVertexIndices = taken
  if (!adds) state.selectedHandles = new Set()
  editor.setMarquee(marqueeRect(start, cx, cy))
  editor.requestRepaint()
}

/** Ends the box; a click without a drag leaves the path, with its changes kept. */
export function finishPathMarquee(d: DragPathMarquee, editor: Editor) {
  editor.setMarquee(null)
  if (!d.dragging && markedPath(d, editor)) nodeEditMethods(editor).exitNodeEditMode?.(true)
}

/** Takes the box away and selects again what was selected at the press. */
export function cancelPathMarquee(d: DragPathMarquee, editor: Editor) {
  editor.setMarquee(null)
  const state = markedPath(d, editor)
  if (!state || !d.dragging) return
  // An undo during the drag may have left fewer points and segments.
  const { vertices, segments } = state
  const segmentOf = (id: number) => vectorHandleParts(id)?.segmentIndex ?? Infinity
  state.selectedVertexIndices = new Set([...d.points].filter((index) => index < vertices.length))
  state.selectedHandles = new Set([...d.handles].filter((id) => segmentOf(id) < segments.length))
  editor.requestRepaint()
}
