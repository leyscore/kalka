import { AUTO_LAYOUT_BREAK_THRESHOLD } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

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
import type { PixelDelta } from '#vue/shared/input/wheel'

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

function lockToAxis({ dx, dy }: PixelDelta): PixelDelta {
  return Math.abs(dx) >= Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy }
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

/** Shows the layers over an auto layout frame that will place them: on whole pixels, unsnapped. */
function previewOverFlow(d: DragMove, { dx, dy }: PixelDelta, editor: Editor) {
  let first = true
  for (const [id, { x, y }] of d.originals) {
    const shown = { x: Math.round(x + dx), y: Math.round(y + dy) }
    if (first) {
      d.appliedDx = shown.x - x
      d.appliedDy = shown.y - y
      first = false
    }
    editor.graph.updateNodePositionPreview(id, shown.x, shown.y)
  }
}

function previewMove(d: DragMove, { dx, dy }: PixelDelta, editor: Editor) {
  d.appliedDx = dx
  d.appliedDy = dy
  for (const [id, { x, y }] of d.originals)
    editor.graph.updateNodePositionPreview(id, x + dx, y + dy)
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
  d.currentX = cx
  d.currentY = cy
  d.ignoreAutoLayout = ctrlKey
  d.dragStarted ||= startsDrag(sx - d.startScreenX, sy - d.startScreenY)
  if (!d.dragStarted) return

  if (d.autoLayoutParentId && !d.brokeFromAutoLayout) {
    if (!ctrlKey && staysInFlow(d.autoLayoutParentId, cx, cy, editor)) {
      computeAutoLayoutIndicator(d, cx, cy, editor)
      return
    }
    d.brokeFromAutoLayout = true
  }

  const pulled = { dx: cx - d.startX, dy: cy - d.startY }
  const delta = shiftKey ? lockToAxis(pulled) : pulled
  const moving = new Set(d.originals.keys())
  const target = d.keepParents ? null : findMoveDropTarget(cx, cy, editor, moving)
  d.absoluteInsertIndex = absoluteIndex(d, target, cx, cy, editor, moving)

  if (target && target.layoutMode !== 'NONE' && !ctrlKey) {
    computeAutoLayoutIndicatorForFrame(target, cx, cy, editor)
    previewOverFlow(d, delta, editor)
  } else {
    editor.setLayoutInsertIndicator(null)
    const snapped = applyMoveSnap(d, delta.dx, delta.dy, editor, ctrlKey)
    // Snapping must not pull the layers off a locked axis.
    previewMove(d, shiftKey ? lockToAxis(snapped) : snapped, editor)
  }
  editor.setDropTarget(target?.id ?? null)
  editor.requestRepaint()
}

/** Ends a move: a click selects, a reorder takes its slot, and layers drop where they are shown. */
export function handleMoveUp(d: DragMove, editor: Editor) {
  const slot = editor.state.layoutInsertIndicator
  editor.setLayoutInsertIndicator(null)
  editor.setSnapGuides([])
  if (!d.dragStarted) {
    if (d.selectOnClick) editor.select([d.selectOnClick])
  } else if (slot) {
    // Shaking a layer in place is not a reorder.
    if (startsDrag(d.currentX - d.startX, d.currentY - d.startY)) {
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
