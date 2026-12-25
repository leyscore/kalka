import type { Editor } from '@kalka/core/editor'
import type { Vector } from '@kalka/scene-graph/primitives'

const CANVAS = '[data-test-id="canvas-element"]'

/** Where the canvas in use is in the window, or the whole window while there is none. */
function canvasBox(): Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> {
  const canvas =
    document.querySelector(`[data-active-pane="true"] ${CANVAS}`) ?? document.querySelector(CANVAS)
  return (
    canvas?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight
    }
  )
}

/** The middle of the canvas, from its own corner. */
export function viewportCanvasCenter(): Vector {
  const { width, height } = canvasBox()
  return { x: width / 2, y: height / 2 }
}

/** The point of the design that is in the middle of the canvas, however it is moved and zoomed. */
export function pointInMiddle(
  editor: Pick<Editor, 'screenToCanvas'> & { viewportCanvasCenter: typeof viewportCanvasCenter }
): Vector {
  const { x, y } = editor.viewportCanvasCenter()
  return editor.screenToCanvas(x, y)
}

/** The middle of the canvas, from the window's corner. */
export function viewportScreenCenter(): Vector {
  const { left, top } = canvasBox()
  const { x, y } = viewportCanvasCenter()
  return { x: left + x, y: top + y }
}
