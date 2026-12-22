import type { Point, Stage } from '#vue-tests/shared/input/stage'

import type { Tool } from '@kalka/core/editor'

import { handleDrawMove, startShapeDraw, startTextDraw } from '#vue/shared/input/draw'
import type { DragDraw, DragState } from '#vue/shared/input/types'

/** Presses with a tool, which puts a layer of no size there and starts to size it. */
export function startDrawing({ editor }: Stage, tool: Tool, from: Point): DragDraw {
  const started: DragState[] = []
  const start = tool === 'TEXT' ? startTextDraw : startShapeDraw
  editor.setTool(tool)
  start(...from, editor, (drag) => started.push(drag))
  const [drag] = started
  if (drag?.type !== 'draw') throw new Error(`${tool} started no drawing`)
  return drag
}

/** Draws with a tool from one point to another, or clicks when there is only one. */
export function draw(stage: Stage, tool: Tool, from: Point, to?: Point, shiftKey = false) {
  const drag = startDrawing(stage, tool, from)
  if (to) handleDrawMove(drag, ...to, shiftKey)
  drag.commit()
  const drawn = stage.editor.graph.getNode(drag.nodeId)
  if (!drawn) throw new Error(`${tool} left nothing`)
  return drawn
}
