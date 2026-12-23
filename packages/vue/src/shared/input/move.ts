import type { Editor } from '@kalka/core/editor'
import { drawnLayers, type SceneNode } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'
import type { Vector } from '@kalka/scene-graph/primitives'

import {
  autoLayoutInsertIndex,
  computeAutoLayoutIndicator,
  computeAutoLayoutIndicatorForFrame
} from '#vue/shared/input/auto-layout'
import { findMoveDropTarget } from '#vue/shared/input/drop-target'
import { carriesPage, showCarried } from '#vue/shared/input/move/carry'
import { dropMovedLayers } from '#vue/shared/input/move/drop'
import { startsDrag } from '#vue/shared/input/press'
import { applyMoveSnap } from '#vue/shared/input/snap/move'
import type { DragMove } from '#vue/shared/input/types'

const MAIN_AXIS_REACH = 8

export { MOVE_DRAG_START_THRESHOLD_PX } from '#vue/shared/input/press'

/** How far across its flow a layer is dragged before it leaves its auto layout frame. */
const CROSS_AXIS_REACH = 96

/**
 * Modifiers read on every pointer move. Shift allows one axis only, the longer one so far. Control
 * disables snapping, and makes layers absolute inside auto layout.
 */
export type MoveModifiers = Partial<Pick<MouseEvent, 'ctrlKey' | 'shiftKey'>>

function lockToAxis({ x, y }: Vector): Vector {
  return Math.abs(x) >= Math.abs(y) ? { x, y: 0 } : { x: 0, y }
}

/** Whether the pointer is still over the frame, or near enough to only reorder its layers. */
function staysInFlow(frameId: string, cx: number, cy: number, editor: Editor): boolean {
  const frame = editor.graph.getNode(frameId)
  if (!frame) return false
  const { x, y } = getAbsolutePosition(frame, drawnLayers(editor.graph))
  const isRow = frame.layoutMode === 'HORIZONTAL'
  const reachX = isRow ? MAIN_AXIS_REACH : CROSS_AXIS_REACH
  const reachY = isRow ? CROSS_AXIS_REACH : MAIN_AXIS_REACH
  return (
    cx >= x - reachX &&
    cx <= x + frame.width + reachX &&
    cy >= y - reachY &&
    cy <= y + frame.height + reachY
  )
}

/**
 * Child index for a layer dropped as absolute. A newcomer is inserted at the pointer; a layer from
 * this same frame is raised above its siblings.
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
  // One past the last child, counting the moved layers themselves: the graph limits it to the end.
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

/** What the layers would go into, if they may change parents and something on the page stays. */
function dropTarget(
  d: DragMove,
  cx: number,
  cy: number,
  editor: Editor,
  moving: ReadonlySet<string>
): SceneNode | null {
  if (d.keepParents || carriesPage(d, editor)) return null
  return findMoveDropTarget(cx, cy, editor, moving)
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
  const target = dropTarget(d, cx, cy, editor, moving)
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
    d.offset = offset
    if (!showCarried(d, editor)) showLayers(d, editor, (pressed) => shifted(pressed, offset))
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
      // Reordering inside an instance first makes its slot editable, which would add an undo step.
      editor.undo.runBatch('Reorder', () => {
        for (const id of d.originals.keys())
          editor.reorderInAutoLayout(id, slot.parentId, slot.index)
      })
    }
  } else {
    dropMovedLayers(d, editor)
  }
  editor.setCarried(null)
  editor.setDropTarget(null)
}
