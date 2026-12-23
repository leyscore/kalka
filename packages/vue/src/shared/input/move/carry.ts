import type { Editor } from '@kalka/core/editor'
import { isShownOnCanvas } from '@kalka/scene-graph'

import type { DragMove } from '#vue/shared/input/types'

/** From how many layers a drag of the whole page carries it, rather than showing each one move. */
export const CARRIED_FROM = 50

/** Whether everything the page shows is being dragged, and nothing else. */
function movesWholePage({ originals }: DragMove, editor: Editor): boolean {
  if (originals.size < CARRIED_FROM) return false
  const { graph, state } = editor
  const page = graph.getNode(state.currentPageId)
  if (!page) return false
  for (const { parentId } of originals.values()) if (parentId !== page.id) return false
  return graph
    .getChildren(page.id)
    .every((layer) => originals.has(layer.id) || !isShownOnCanvas(graph, layer))
}

/** Whether the drag carries the page, settled at its first move. */
export function carriesPage(d: DragMove, editor: Editor): boolean {
  return (d.carries ??= movesWholePage(d, editor))
}

/**
 * Shows a drag of the whole page as one move: thousands of layers then follow the pointer at the
 * cost of a pan, their places written once at the drop. False when each has to be shown moving.
 */
export function showCarried(d: DragMove, editor: Editor): boolean {
  if (!carriesPage(d, editor)) return false
  const ids = editor.state.carried?.ids ?? new Set(d.originals.keys())
  editor.setCarried({ ids, dx: d.offset.x, dy: d.offset.y })
  return true
}
