import type { Editor } from '@kalka/core/editor'

import type { DragPan } from '#vue/shared/input/types'

type ScreenPoint = Pick<MouseEvent, 'clientX' | 'clientY'>

/** Picks up the canvas itself, with the hand tool, the middle button or a finger. */
export function panDrag({ clientX, clientY }: ScreenPoint, { state }: Editor): DragPan {
  return { type: 'pan', origin: { x: state.panX - clientX, y: state.panY - clientY } }
}

export function handlePanMove({ origin }: DragPan, pointer: ScreenPoint, editor: Editor) {
  editor.state.panX = origin.x + pointer.clientX
  editor.state.panY = origin.y + pointer.clientY
  editor.requestRepaint()
}
