import type { Ref } from 'vue'

import type { Tool } from '@kalka/core/editor'

import { clearPenHover, pressPen } from '#vue/canvas/pen/input'
import { tryStartScale } from '#vue/canvas/scale/input'
import type { ScreenArrowInput } from '#vue/canvas/screen-arrows/input'
import { startShapeBuilderDrag } from '#vue/canvas/shape-builder/input'
import { tryStartTextOnPath } from '#vue/canvas/text-on-path/input'
import { startVariableWidthDrag } from '#vue/canvas/variable-width/input'
import { startShapeDraw, startTextDraw } from '#vue/shared/input/draw'
import { panDrag } from '#vue/shared/input/pan'
import { pressSelection, type CanvasPress, type PressContext } from '#vue/shared/input/select'
import type { DragState } from '#vue/shared/input/types'
import { handlePenNodeEditDown } from '#vue/shared/input/vector'
import { getNodeEditState } from '#vue/shared/input/vector/state'

interface ToolContext extends PressContext {
  arrows: ScreenArrowInput
  cursor: Ref<string | null>
}

/** Tools that work on the selection: off their own handles, a press selects as usual. */
const SELECTION_TOOLS: Partial<
  Record<Tool, (press: CanvasPress, context: ToolContext) => DragState | null>
> = {
  SELECT: () => null,
  SCALE: ({ cx, cy }, { editor }) => tryStartScale(cx, cy, editor),
  SHAPE_BUILDER: ({ cx, cy, event }, { editor }) =>
    startShapeBuilderDrag(cx, cy, event.altKey, editor),
  VARIABLE_WIDTH: ({ cx, cy, event }, { editor }) =>
    startVariableWidthDrag(cx, cy, event.altKey, editor)
}

/** Starts what the active tool does where a button goes down on the canvas. */
export function pressTool(press: CanvasPress, context: ToolContext) {
  const { editor, hitFns, setDrag, cursor } = context
  const { cx, cy, event } = press
  const tool = editor.state.activeTool
  if (event.button === 1 || tool === 'HAND') {
    setDrag(panDrag(event, editor))
    return
  }

  const startOnSelection = SELECTION_TOOLS[tool]
  if (startOnSelection) {
    const drag = startOnSelection(press, context)
    if (drag) setDrag(drag)
    else pressSelection(press, context)
    return
  }

  if (tool === 'PEN') {
    clearPenHover(editor)
    if (getNodeEditState(editor)) {
      handlePenNodeEditDown(event, cx, cy, editor)
      return
    }
    setDrag(pressPen(cx, cy, editor))
    cursor.value = 'crosshair'
  } else if (tool === 'PENCIL') {
    editor.pencilBegin(cx, cy)
    setDrag({ type: 'pencil' })
  } else if (tool === 'CONNECT') {
    context.arrows.startDrag(press)
  } else if (tool === 'TEXT') {
    if (!tryStartTextOnPath(cx, cy, editor, hitFns)) startTextDraw(cx, cy, editor, setDrag)
  } else {
    startShapeDraw(cx, cy, editor, setDrag)
  }
}
