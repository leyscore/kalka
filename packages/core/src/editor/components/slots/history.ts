import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'

/** Puts a layer and all it holds back as they were, at the place the live one has now. */
function restoreInPlace(
  { graph }: EditorContext,
  id: string,
  layers: ReturnType<typeof snapshotSubtree>
): void {
  const root = layers.get(id)
  if (!root?.parentId) return
  const place = graph.getNode(root.parentId)?.childIds.indexOf(id) ?? -1
  graph.deleteNode(id)
  restoreSubtree(graph, root, root.parentId, layers)
  if (place !== -1) graph.insertChildAt(id, root.parentId, place)
}

/**
 * Runs a change to what some layers hold as one undo step that brings all of it back. An
 * instance whose slot gets its own content, or a component that gets a slot, has layers unlinked
 * and made again, which undoing field by field cannot express.
 */
export function recordSubtreeEdit(
  ctx: EditorContext,
  label: string,
  rootIds: readonly string[],
  change: () => void
): void {
  const capture = () => rootIds.map((id) => ({ id, layers: snapshotSubtree(ctx.graph, id) }))
  const settle = () => {
    for (const id of rootIds) ctx.runLayoutForNode(id)
    ctx.requestRender()
  }
  const restoring = (roots: ReturnType<typeof capture>) => () => {
    for (const { id, layers } of roots) restoreInPlace(ctx, id, layers)
    settle()
  }
  const before = capture()
  change()
  const after = capture()
  settle()
  ctx.undo.push({ label, forward: restoring(after), inverse: restoring(before) })
}
