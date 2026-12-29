import { deletePickedWidthPoint } from '@kalka/vue'

import { leaveComments } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'
import type { ShortcutContext } from '@/app/shell/keyboard/definition'

type SelectionContext = Pick<ShortcutContext, 'store' | 'runCommand'>

/** Whether a path is open, being edited or drawn, so keys that move the selection wait. */
function isInPath({ state }: EditorStore): boolean {
  return Boolean(state.nodeEditState ?? state.penState)
}

/** Deletes the points chosen in a path being edited, or else the selected layers. */
export function deleteSelection(
  { store, runCommand }: SelectionContext,
  { breakPath = false } = {}
): void {
  // The Variable width tool's picked width point goes first, as in Figma.
  if (deletePickedWidthPoint(store) || store.deletePickedScreenArrow()) return
  const path = store.state.nodeEditState
  if (!path || path.selectedVertexIndices.size + path.selectedHandles.size === 0) {
    runCommand('selection.delete')
  } else if (breakPath) {
    store.nodeEditBreakAtVertex()
  } else {
    store.nodeEditDeleteSelected()
  }
}

/** Goes into the selected layer: its path, its text or its children. */
function enterLayer(store: EditorStore): void {
  const layer = store.selectedNode.value
  if (layer?.type === 'VECTOR') {
    // Figma opens a selected vector's path, as a double-click does.
    store.enterNodeEditMode(layer.id)
  } else if (layer?.type === 'TEXT') {
    // A frame later, or the text's hidden field would take this very Enter for a new line.
    requestAnimationFrame(() => {
      store.startTextEditing(layer.id)
      store.textCaret?.selectAll()
      store.requestRender()
    })
  } else {
    store.selectChildren()
  }
}

/** Enter: finishes the path being drawn or edited, or goes into the selected layer. */
export function openSelection(store: EditorStore): void {
  const { nodeEditState, penState } = store.state
  if (nodeEditState) store.exitNodeEditMode(true)
  else if (penState) store.penCommit(false)
  else enterLayer(store)
}

export function selectParent(store: EditorStore): void {
  if (!isInPath(store)) store.selectParent()
}

/** Selects the next or previous sibling, and returns whether the selection moved. */
export function selectSibling(store: EditorStore, step: 1 | -1): boolean {
  return !isInPath(store) && store.selectSibling(step)
}

/** Escape leaves the innermost thing going on, one per press, and deselects once none is left. */
export function leaveOrDeselect(store: EditorStore): void {
  if (leaveComments(store)) return
  // The canvas hears the key next, and takes away the box drawn around points of the path.
  if (store.state.exclusiveDrag) return
  const { play, rotationPreview, nodeEditState, penState, enteredContainerId } = store.state
  if (play) store.stopPlay()
  else if (rotationPreview) store.setRotationPreview(null)
  else if (nodeEditState) store.exitNodeEditMode(true)
  else if (penState) store.penCancel()
  else if (enteredContainerId) store.exitContainer()
  else {
    store.clearSelection()
    store.pickScreenArrow(null)
    store.setTool('SELECT')
  }
}

/** Turns a selected frame's auto layout on or off, or wraps any other selection in one. */
export function toggleAutoLayout({ store, runCommand }: SelectionContext): void {
  const layers = store.selectedNodes.value
  const [frame] = layers
  if (layers.length !== 1 || frame.type !== 'FRAME') {
    if (layers.length > 0) runCommand('selection.wrapInAutoLayout')
  } else if (frame.layoutMode === 'NONE') {
    store.addAutoLayout(frame.id)
  } else {
    store.setLayoutMode(frame.id, 'NONE')
  }
}
