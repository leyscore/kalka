import type { Editor, MoveOriginal } from '@kalka/core/editor'
import { readIcon, type SceneNode } from '@kalka/scene-graph'

import type { DragMove } from '#vue/shared/input/types'

/** A layer, then each one that holds it up to the page. */
function* lineage(id: string | null | undefined, editor: Editor): Generator<SceneNode> {
  let node = id ? editor.graph.getNode(id) : undefined
  while (node) {
    yield node
    node = node.parentId ? editor.graph.getNode(node.parentId) : undefined
  }
}

function isLockedInTree(id: string, editor: Editor): boolean {
  for (const node of lineage(id, editor)) if (node.locked) return true
  return false
}

/** Whether nothing selected can move: locked layers, and layers inside locked ones, stay put. */
export function selectionIsLocked(editor: Editor): boolean {
  return [...editor.state.selectedIds].every((id) => isLockedInTree(id, editor))
}

/**
 * Whether pressing `hit` should drag the current selection, as in Figma: the hit lies inside a
 * selected layer, or a selected layer under the point lies inside the hit group or boolean.
 */
export function pressesSelection(
  hit: SceneNode,
  cx: number,
  cy: number,
  { graph, state }: Editor
): boolean {
  return [...state.selectedIds].some((id) => {
    if (id === hit.id) return false
    const holdsHit = graph.isDescendant(hit.id, id)
    return holdsHit || (graph.isDescendant(id, hit.id) && graph.isPointInNode(id, cx, cy))
  })
}

/**
 * Whether clicking `hit` inside the selection selects it: not when a selected group or icon
 * holds it, which a double-click opens instead.
 */
export function clickSelectsInside(hit: SceneNode, editor: Editor): boolean {
  for (const holder of lineage(hit.parentId, editor)) {
    if (!editor.state.selectedIds.has(holder.id)) continue
    return holder.type !== 'GROUP' && holder.type !== 'BOOLEAN_OPERATION' && !readIcon(holder)
  }
  return false
}

/** Whether an auto layout frame places the layer. */
function isInFlow(node: SceneNode, parent: SceneNode | undefined): boolean {
  return !!parent && parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE'
}

/**
 * The layer that moves when a selected one is dragged: itself, or the outermost instance around
 * it that auto layout places.
 */
function movedLayer(id: string, editor: Editor): SceneNode | undefined {
  const line = [...lineage(id, editor)]
  const instance = line.findLast(
    (node, index) => node.type === 'INSTANCE' && isInFlow(node, line.at(index + 1))
  )
  return instance ?? line.at(0)
}

/** Copies of the selected layers, left selected in their place, for Alt to drag away. */
function duplicateSelection(editor: Editor): Map<string, MoveOriginal> {
  const copies = new Map<string, MoveOriginal>()
  for (const id of editor.state.selectedIds) {
    const source = editor.graph.getNode(id)
    if (!source) continue
    const { x, y } = source
    const parentId = source.parentId ?? editor.state.currentPageId
    const copy = editor.duplicateNode(source, parentId, { x, y })
    if (copy) copies.set(copy.id, { x, y, parentId })
  }
  editor.select([...copies.keys()])
  editor.requestRender()
  return copies
}

function movedOriginals(editor: Editor): Map<string, MoveOriginal> {
  const originals = new Map<string, MoveOriginal>()
  for (const id of editor.state.selectedIds) {
    const node = isLockedInTree(id, editor) ? undefined : movedLayer(id, editor)
    if (!node) continue
    const { x, y, style } = node
    const parentId = node.parentId ?? editor.state.currentPageId
    originals.set(node.id, { x, y, parentId, style: { ...style } })
  }
  return originals
}

/** The auto layout frame that places the only layer that moves, which a drag first reorders in. */
function reorderedFrame(
  originals: ReadonlyMap<string, MoveOriginal>,
  editor: Editor
): string | undefined {
  const [id, other] = originals.keys()
  const node = id && !other ? editor.graph.getNode(id) : undefined
  const parent = editor.graph.getNode(node?.parentId ?? '')
  return node && isInFlow(node, parent) ? parent?.id : undefined
}

/** The drag that moves the selection, or with `duplicate` a copy of it. */
export function createSelectionMoveDrag(
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  editor: Editor,
  duplicate: boolean
): DragMove {
  const selected = editor.state.selectedIds
  const duplicated = duplicate && selected.size > 0
  const previousSelection = new Set(selected)
  const originals = duplicated ? duplicateSelection(editor) : movedOriginals(editor)
  const drag: DragMove = {
    type: 'move',
    startX: cx,
    startY: cy,
    currentX: cx,
    currentY: cy,
    startScreenX: sx,
    startScreenY: sy,
    appliedDx: 0,
    appliedDy: 0,
    dragStarted: duplicated,
    originals
  }
  if (duplicated) {
    drag.duplicated = true
    drag.duplicatedPreviousSelection = previousSelection
  } else {
    drag.autoLayoutParentId = reorderedFrame(originals, editor)
  }
  return drag
}
