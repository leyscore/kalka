import type { EditorContext } from '#core/editor/types'

import { restoreSubtree, snapshotSubtree } from './subtree'

/**
 * Records layers a command has just made as one undo step: undo deletes them and selects what was
 * selected before, redo makes those that are gone again and selects them all.
 */
export function recordCreated(
  ctx: EditorContext,
  label: string,
  ids: readonly string[],
  selectedBefore: ReadonlySet<string>
) {
  const copies = snapshotSubtree(ctx.graph, ...ids)
  ctx.undo.push({
    label,
    forward: () => {
      for (const id of ids.filter((made) => !ctx.graph.getNode(made))) {
        const parentId = copies.get(id)?.parentId ?? ctx.state.currentPageId
        if (restoreSubtree(ctx.graph, copies, id, parentId)) ctx.runLayoutForNode(id)
      }
      ctx.setSelectedIds(new Set(ids))
    },
    inverse: () => {
      for (const id of ids.toReversed()) ctx.graph.deleteNode(id)
      ctx.setSelectedIds(new Set(selectedBefore))
    }
  })
}
