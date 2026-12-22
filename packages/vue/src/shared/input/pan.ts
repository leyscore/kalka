import type { Editor } from '@kalka/core/editor'

import type { DragPan } from '#vue/shared/input/types'

type ScreenPoint = Pick<MouseEvent, 'clientX' | 'clientY'>

/** Picks up the canvas itself, with the hand tool, the middle button or a finger. */
export function panDrag({ clientX, clientY }: ScreenPoint, { state }: Editor): DragPan {
  return {
    type: 'pan',
    startScreenX: clientX,
    startScreenY: clientY,
    startPanX: state.panX,
    startPanY: state.panY
  }
}

export function handlePanMove(d: DragPan, { clientX, clientY }: ScreenPoint, editor: Editor) {
  editor.state.panX = d.startPanX + clientX - d.startScreenX
  editor.state.panY = d.startPanY + clientY - d.startScreenY
  editor.requestRepaint()
}
