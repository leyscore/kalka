import type { Editor } from '@kalka/core/editor'
import { isShownOnCanvas } from '@kalka/scene-graph'

import type { DragMove } from '#vue/shared/input/types'

/** From how many layers a drag of the whole page carries it, rather than showing each one move. */
export const CARRIED_FROM = 50

/**
 * The layers left behind when everything else the page shows is being dragged; false when that is
 * not all that moves. Only locked ones may stay, such as a background: nothing drops into them.
 */
function leftByWholePage({ originals }: DragMove, editor: Editor): ReadonlySet<string> | false {
  if (originals.size < CARRIED_FROM) return false
  const { graph, state } = editor
  const page = graph.getNode(state.currentPageId)
  if (!page) return false
  for (const { parentId } of originals.values()) if (parentId !== page.id) return false
  const left = graph
    .getChildren(page.id)
    .filter((layer) => !originals.has(layer.id) && isShownOnCanvas(graph, layer))
  return left.every(({ locked }) => locked) && new Set(left.map(({ id }) => id))
}

/** Whether the drag carries the page, settled at its first move. */
export function carriesPage(d: DragMove, editor: Editor): boolean {
  return (d.carries ??= leftByWholePage(d, editor)) !== false
}

/**
 * Shows a drag of the whole page as one move: thousands of layers then follow the pointer at the
 * cost of a pan, their places written once at the drop. False when each has to be shown moving.
 */
export function showCarried(d: DragMove, editor: Editor): boolean {
  if (!carriesPage(d, editor) || !d.carries) return false
  const ids = editor.state.carried?.ids ?? new Set(d.originals.keys())
  editor.setCarried({ ids, held: d.carries, dx: d.offset.x, dy: d.offset.y })
  return true
}
