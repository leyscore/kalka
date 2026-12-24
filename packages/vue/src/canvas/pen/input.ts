import type { Editor } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'

import { createPenDrag } from '#vue/canvas/pen/drag'
import type { DragPen } from '#vue/shared/input/types'

/** A click this close to the first vertex, in screen pixels, closes the path. */
const CLOSING_REACH = 8

/** The first point of the path being drawn, when it is close enough to close the path on. */
function closingPoint(editor: Editor, cx: number, cy: number): Vector | null {
  const { penState } = editor.state
  if (!penState || penState.vertices.length <= 2) return null
  const [first] = penState.vertices
  return Math.hypot(cx - first.x, cy - first.y) < CLOSING_REACH ? first : null
}

/** A press of the Pen tool: closes the path on its first point, or adds one to it. */
export function pressPen(cx: number, cy: number, editor: Editor): DragPen {
  const first = closingPoint(editor, cx, cy)
  editor.penSetPendingClose(first !== null)
  if (first) {
    editor.penSetClosingToFirst(true)
    return createPenDrag(first.x, first.y)
  }
  editor.penAddVertex(cx, cy)
  return createPenDrag(cx, cy)
}

/** Draws the next segment up to the pointer, and lights the first point where a press closes. */
export function updatePenHover(cx: number, cy: number, editor: Editor) {
  const { state } = editor
  if (state.activeTool !== 'PEN' || !state.penState) return
  state.penCursorX = cx
  state.penCursorY = cy
  if (state.penState.vertices.length > 2)
    editor.penSetClosingToFirst(closingPoint(editor, cx, cy) !== null)
  editor.requestRepaint()
}

/** Takes away the segment drawn up to the pointer. */
export function clearPenHover({ state }: Editor) {
  state.penCursorX = null
  state.penCursorY = null
}
