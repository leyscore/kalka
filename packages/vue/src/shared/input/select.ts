import type { Editor } from '@kalka/core/editor'
import type { NodeType, SceneNode } from '@kalka/scene-graph'

import { tryStartBlurHandle } from '#vue/shared/input/blur'
import { tryStartCornerRadius } from '#vue/shared/input/corner-radius'
import type { PointerCoords } from '#vue/shared/input/geometry'
import { tryStartGradientHandle } from '#vue/shared/input/gradient'
import { tryStartResize } from '#vue/shared/input/resize/start'
import { tryStartRotation } from '#vue/shared/input/rotate'
import { resolveHit, type HitTestFns } from '#vue/shared/input/select/hit'
import {
  clickSelectsInside,
  createSelectionMoveDrag,
  pressesSelection,
  selectionIsLocked
} from '#vue/shared/input/select/move'
import { tryStartSmartSelection } from '#vue/shared/input/smart-selection'
import { tryStartAutoLayoutValueDrag } from '#vue/shared/input/spacing-drag'
import type { DragMarquee, DragState } from '#vue/shared/input/types'
import { handleNodeEditDown } from '#vue/shared/input/vector'
import { getNodeEditState } from '#vue/shared/input/vector/state'

export type { HitTestFns } from '#vue/shared/input/select/hit'
export { resolveHit } from '#vue/shared/input/select/hit'
export { updateHoverCursor } from '#vue/shared/input/select/hover'

/** Where a button went down on the canvas, with the event that carries the keys held. */
export interface CanvasPress extends PointerCoords {
  event: MouseEvent
}

export interface PressContext {
  editor: Editor
  hitFns: HitTestFns
  setDrag: (d: DragState) => void
  /** Puts the caret in the text being edited; false when the press was outside it. */
  pressEditedText: (cx: number, cy: number, shiftKey: boolean) => boolean
}

/** Containers whose empty area a Cmd-drag draws a marquee in. */
const MARQUEE_CONTAINERS: ReadonlySet<NodeType> = new Set([
  'FRAME',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET'
])

function isDeep({ metaKey, ctrlKey }: MouseEvent): boolean {
  return metaKey || ctrlKey
}

/** A marquee from the press; a frame or section keeps it to the layers it holds. */
function startMarquee(
  { cx, cy }: CanvasPress,
  { editor, setDrag }: PressContext,
  inside: Pick<DragMarquee, 'containerId' | 'selectOnClick'>
) {
  editor.clearSelection()
  setDrag({ type: 'marquee', start: { x: cx, y: cy }, ...inside })
}

function startMarqueeHere(press: CanvasPress, context: PressContext) {
  const { graph, state } = context.editor
  const container = graph.hitTestOpenContainer({ x: press.cx, y: press.cy }, state.currentPageId)
  startMarquee(press, context, { containerId: container?.id })
}

/**
 * Picks up what is drawn over the selection, topmost first: a gradient or blur handle, a corner
 * radius, the rotation, a resize handle, a smart selection's gap or layer centre, and a padding or
 * the gap of an auto layout frame. A press on a smart selection's Tidy up button is over at once.
 */
function pressHandle({ cx, cy, event }: CanvasPress, { editor, setDrag }: PressContext): boolean {
  const drag =
    tryStartGradientHandle(editor, cx, cy) ??
    tryStartBlurHandle(editor, cx, cy) ??
    tryStartCornerRadius(editor, cx, cy, event.altKey) ??
    tryStartRotation(editor, cx, cy) ??
    tryStartResize(cx, cy, editor) ??
    tryStartSmartSelection(editor, cx, cy) ??
    tryStartAutoLayoutValueDrag(editor, cx, cy, event.altKey)
  if (drag && drag !== 'tidied') setDrag(drag)
  return drag !== null
}

/** Whether a selected layer is under the press, below the layer that was hit. */
function isOverSelection(hit: SceneNode, { cx, cy }: CanvasPress, { graph, state }: Editor) {
  if (state.selectedIds.has(hit.id)) return false
  return [...state.selectedIds].some(
    (id) => !graph.isDescendant(hit.id, id) && graph.isPointInNode(id, { x: cx, y: cy })
  )
}

/** A press on a layer: selects it, or keeps the selection it lands in, and starts moving it. */
function pressLayer(hit: SceneNode, press: CanvasPress, context: PressContext) {
  const { editor, setDrag } = context
  const { cx, cy, sx, sy, event } = press
  // The deep hit is the innermost layer under the pointer, so a frame there is empty at that point.
  // As in Figma, dragging from it with Cmd held draws a marquee inside it.
  const isEmptyArea = MARQUEE_CONTAINERS.has(hit.type) && hit.childIds.length > 0
  if (isDeep(event) && !event.shiftKey && isEmptyArea) {
    startMarquee(press, context, { containerId: hit.id, selectOnClick: hit.id })
    return
  }

  // As in Figma, a press inside a selected layer drags it, even under a layer drawn over it.
  const isSelected = (id: string) => editor.state.selectedIds.has(id)
  const isOver = !event.shiftKey && isOverSelection(hit, press, editor)
  const keepsSelection = !event.shiftKey && (isOver || pressesSelection(hit, cx, cy, editor))
  if (event.shiftKey) editor.select([hit.id], true)
  else if (!keepsSelection && !isSelected(hit.id)) editor.select([hit.id])
  if (selectionIsLocked(editor)) return

  const drag = createSelectionMoveDrag(cx, cy, sx, sy, editor, event.altKey)
  // A click without dragging still selects a layer inside a selected frame; groups need a double-click.
  if (keepsSelection && !isSelected(hit.id) && (isOver || clickSelectsInside(hit, editor)))
    drag.selectOnClick = hit.id
  setDrag(drag)
}

/** A press in a document open to view only, where nothing it starts moves a layer. */
function pressToView(press: CanvasPress, context: PressContext) {
  const { editor, hitFns } = context
  const { cx, cy, event } = press
  const hit = resolveHit(cx, cy, editor, hitFns, isDeep(event))
  if (!hit) startMarqueeHere(press, context)
  else if (event.shiftKey) editor.select([hit.id], true)
  else if (!editor.state.selectedIds.has(hit.id)) editor.select([hit.id])
}

/** A press of the Select tool: on the path or text being edited, on a handle, or on a layer. */
export function pressSelection(press: CanvasPress, context: PressContext) {
  const { editor, hitFns, setDrag, pressEditedText } = context
  const { cx, cy, event } = press
  if (editor.state.viewOnly) {
    pressToView(press, context)
    return
  }
  if (getNodeEditState(editor)) {
    handleNodeEditDown(event, cx, cy, editor, setDrag)
    return
  }
  if (editor.state.editingTextId) {
    if (pressEditedText(cx, cy, event.shiftKey)) return
    if (editor.state.editingTextId) editor.commitTextEdit()
  }
  if (pressHandle(press, context)) return
  const hit = resolveHit(cx, cy, editor, hitFns, isDeep(event))
  if (hit) pressLayer(hit, press, context)
  else if (!editor.state.enteredContainerId) startMarqueeHere(press, context)
}
