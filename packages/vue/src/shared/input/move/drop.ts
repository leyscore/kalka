import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import { reparentDroppedNodes } from '#vue/shared/input/drop-target'
import type { DragMove } from '#vue/shared/input/types'

function hasMoved(d: DragMove, editor: Editor): boolean {
  return [...d.originals].some(([id, { x, y }]) => {
    const node = editor.graph.getNode(id)
    return node !== undefined && (node.x !== x || node.y !== y)
  })
}

/** Takes back the copies an Alt-press made, when they never went anywhere. */
function discardCopies(d: DragMove, editor: Editor) {
  for (const id of [...d.originals.keys()].toReversed()) editor.graph.deleteNode(id)
  editor.select([...(d.duplicatedPreviousSelection ?? [])])
  editor.requestRender()
}

/** The auto layout frame that lays out the children of a parent, if it does. */
function flowOf(id: string | null | undefined, editor: Editor): SceneNode | null {
  const node = id ? editor.graph.getNode(id) : undefined
  return node && node.layoutMode !== 'NONE' ? node : null
}

/** Control into auto layout: absolute first, so layout keeps the positions the move writes. */
function leaveFlowOfTarget(d: DragMove, editor: Editor) {
  if (!d.ignoreAutoLayout || d.keepParents || !flowOf(editor.state.dropTargetId, editor)) return
  for (const id of d.originals.keys()) {
    if (editor.graph.getNode(id)?.layoutPositioning === 'ABSOLUTE') continue
    editor.updateNodeWithUndo(id, { layoutPositioning: 'ABSOLUTE' }, 'Ignore auto layout')
  }
}

function leavesItsFlow(d: DragMove, id: string, editor: Editor): boolean {
  const node = editor.graph.getNode(id)
  const flow = flowOf(node?.parentId, editor)
  if (!flow || d.keepParents || node?.layoutPositioning === 'ABSOLUTE') return false
  return flow.id !== (editor.state.dropTargetId ?? editor.state.currentPageId)
}

/** Writes the previewed positions for real, over the ones the layers were pressed at. */
function writePositions(d: DragMove, editor: Editor) {
  const { graph } = editor
  for (const [id, { x, y, style }] of d.originals)
    graph.updateNodePreview(id, { x, y, ...(style && { style: { ...style } }) })
  for (const [id, { x, y }] of d.originals) {
    const position = { x: x + d.appliedDx, y: y + d.appliedDy }
    // Laying out now would snap the layer back into its slot before it leaves the frame.
    if (leavesItsFlow(d, id, editor)) graph.updateNode(id, position)
    else editor.updateNode(id, position)
  }
}

/** Puts the layers in the frame under the pointer; a section takes in the ones it now covers. */
function changeParents(d: DragMove, editor: Editor) {
  const ids = [...d.originals.keys()]
  reparentDroppedNodes(editor, ids, editor.state.dropTargetId)
  for (const id of ids) {
    if (editor.graph.getNode(id)?.type === 'SECTION') editor.adoptCoveredLayers(id)
  }
}

/** Closes the gaps moved layers leave in auto layout frames. */
function closeGaps(d: DragMove, editor: Editor) {
  const parents = new Set([...d.originals.values()].map(({ parentId }) => parentId))
  for (const id of parents) {
    if (editor.graph.getNode(id)?.layoutMode !== 'NONE') editor.runLayoutForNode(id)
  }
}

/** Stacks layers that Control dropped into an auto layout frame where the pointer was. */
function stackAbsoluteLayers(d: DragMove, editor: Editor) {
  const { dropTargetId } = editor.state
  if (!dropTargetId || d.absoluteInsertIndex === undefined) return
  let index = d.absoluteInsertIndex
  for (const id of d.originals.keys()) {
    if (editor.graph.getNode(id)?.parentId !== dropTargetId) continue
    editor.reorderChildWithUndo(id, dropTargetId, index)
    index++
  }
}

/** The layers that held the moved ones before and that hold them now. */
function touchedParents(d: DragMove, editor: Editor): Set<string> {
  const parents = [...d.originals].flatMap(([id, { parentId }]) => [
    parentId,
    editor.graph.getNode(id)?.parentId ?? parentId
  ])
  return new Set(parents)
}

/** Records the layers where the drag shows them, as one undo step with what follows from it. */
export function dropMovedLayers(d: DragMove, editor: Editor) {
  const moved = hasMoved(d, editor)
  if (!moved) {
    if (d.duplicated) discardCopies(d, editor)
    return
  }
  // The batch keeps a slot claim in the same undo step; it carries the edit's own name.
  editor.undo.runBatch(d.duplicated ? 'Duplicate' : 'Move', () => {
    leaveFlowOfTarget(d, editor)
    writePositions(d, editor)
    if (!d.keepParents) changeParents(d, editor)
    closeGaps(d, editor)
    if (d.duplicated) {
      const copies = [...d.originals.keys()]
      editor.commitDuplicateMove(copies, d.duplicatedPreviousSelection ?? new Set())
    } else {
      editor.commitMoveWithReparent(d.originals)
    }
    // After the move is recorded, so undo restores the order before taking the layers back out.
    if (!d.keepParents) stackAbsoluteLayers(d, editor)
    // Groups and booleans the layers left or moved inside fit their children again.
    editor.fitEnclosingGroups(touchedParents(d, editor))
  })
}
