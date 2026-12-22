import { AUTO_LAYOUT_BREAK_THRESHOLD } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import {
  autoLayoutInsertIndex,
  computeAutoLayoutIndicator,
  computeAutoLayoutIndicatorForFrame
} from '#vue/shared/input/auto-layout'
import { findMoveDropTarget } from '#vue/shared/input/drop-target'
import { dropMovedLayers } from '#vue/shared/input/move/drop'
import { startsDrag } from '#vue/shared/input/press'
import { applyMoveSnap } from '#vue/shared/input/snap/move'
import type { DragMove } from '#vue/shared/input/types'

export { MOVE_DRAG_START_THRESHOLD_PX } from '#vue/shared/input/press'

/** How far across its flow a layer is dragged before it leaves its auto layout frame. */
const CROSS_AXIS_REACH = 96

/** Keys held during a move. Figma maps Control to both, Shift to an axis lock. */
export interface MoveModifiers {
  /** Turns off snapping and drops into auto layout as an absolute-positioned layer. */
  ctrlKey?: boolean
  /** Locks the move to the axis it has travelled furthest along. */
  shiftKey?: boolean
}

function lockToAxis({ x, y }: Vector): Vector {
  return Math.abs(x) >= Math.abs(y) ? { x, y: 0 } : { x: 0, y }
}

/** Whether the pointer is still over the frame, or near enough to only reorder its layers. */
function staysInFlow(frameId: string, cx: number, cy: number, editor: Editor): boolean {
  const frame = editor.graph.getNode(frameId)
  if (!frame) return false
  const { x, y } = editor.graph.getAbsolutePosition(frameId)
  const isRow = frame.layoutMode === 'HORIZONTAL'
  const reachX = isRow ? AUTO_LAYOUT_BREAK_THRESHOLD : CROSS_AXIS_REACH
  const reachY = isRow ? CROSS_AXIS_REACH : AUTO_LAYOUT_BREAK_THRESHOLD
  return (
    cx >= x - reachX &&
    cx <= x + frame.width + reachX &&
    cy >= y - reachY &&
    cy <= y + frame.height + reachY
  )
}

/**
 * Where Control drops layers among an auto layout frame's children. Like Figma, layers from
 * elsewhere go in at the cursor; layers already in the frame go on top.
 */
function absoluteIndex(
  d: DragMove,
  target: SceneNode | null,
  cx: number,
  cy: number,
  editor: Editor,
  moving: ReadonlySet<string>
): number | undefined {
  if (!d.ignoreAutoLayout || !target || target.layoutMode === 'NONE') return undefined
  const alreadyThere = [...d.originals.values()].some(({ parentId }) => parentId === target.id)
  // The graph clamps an index past the end, which puts the layers on top.
  return alreadyThere
    ? target.childIds.length
    : autoLayoutInsertIndex(target, cx, cy, editor, moving)
}

function shifted({ x, y }: Vector, by: Vector): Vector {
  return { x: x + by.x, y: y + by.y }
}

function onPixels({ x, y }: Vector): Vector {
  return { x: Math.round(x), y: Math.round(y) }
}

/** Shows each layer where `place` puts it, from where it was pressed. */
function showLayers(d: DragMove, editor: Editor, place: (pressed: Vector) => Vector) {
  for (const [id, pressed] of d.originals) {
    const { x, y } = place(pressed)
    editor.graph.updateNodePositionPreview(id, x, y)
  }
}

/** Follows the pointer: shows the layers where they would land, and what they would land in. */
export function handleMoveMove(
  d: DragMove,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  editor: Editor,
  { ctrlKey = false, shiftKey = false }: MoveModifiers = {}
) {
  d.pointer = { x: cx, y: cy }
  d.ignoreAutoLayout = ctrlKey
  d.dragging ||= startsDrag(sx - d.pressed.x, sy - d.pressed.y)
  if (!d.dragging) return

  if (d.flowId) {
    if (!ctrlKey && staysInFlow(d.flowId, cx, cy, editor)) {
      computeAutoLayoutIndicator(d, cx, cy, editor)
      return
    }
    d.flowId = undefined
  }

  const travelled = { x: cx - d.start.x, y: cy - d.start.y }
  const wanted = shiftKey ? lockToAxis(travelled) : travelled
  const moving = new Set(d.originals.keys())
  const target = d.keepParents ? null : findMoveDropTarget(cx, cy, editor, moving)
  d.absoluteInsertIndex = absoluteIndex(d, target, cx, cy, editor, moving)

  if (target && target.layoutMode !== 'NONE' && !ctrlKey) {
    // The frame will place the layers, so nothing snaps: they only stay on whole pixels.
    computeAutoLayoutIndicatorForFrame(target, cx, cy, editor)
    showLayers(d, editor, (pressed) => onPixels(shifted(pressed, wanted)))
    // The drop moves them all as far as the first one is shown to go.
    const first = d.originals.values().next().value
    const landed = first && onPixels(shifted(first, wanted))
    if (landed) d.offset = { x: landed.x - first.x, y: landed.y - first.y }
  } else {
    editor.setLayoutInsertIndicator(null)
    const snapped = applyMoveSnap(d, wanted, editor, ctrlKey)
    // Snapping must not pull the layers off a locked axis.
    const offset = shiftKey ? lockToAxis(snapped) : snapped
    showLayers(d, editor, (pressed) => shifted(pressed, offset))
    d.offset = offset
  }
  editor.setDropTarget(target?.id ?? null)
  editor.requestRepaint()
}

/** Ends a move: a click selects, a reorder takes its slot, and layers drop where they are shown. */
export function handleMoveUp(d: DragMove, editor: Editor) {
  const slot = editor.state.layoutInsertIndicator
  editor.setLayoutInsertIndicator(null)
  editor.setSnapGuides([])
  if (!d.dragging) {
    if (d.selectOnClick) editor.select([d.selectOnClick])
  } else if (slot) {
    // Shaking a layer in place is not a reorder.
    if (startsDrag(d.pointer.x - d.start.x, d.pointer.y - d.start.y)) {
      // Claiming a slot records its own step; the batch makes it one undo with the reorder.
      editor.undo.runBatch('Reorder', () => {
        for (const id of d.originals.keys())
          editor.reorderInAutoLayout(id, slot.parentId, slot.index)
      })
    }
  } else {
    dropMovedLayers(d, editor)
  }
  editor.setDropTarget(null)
}
