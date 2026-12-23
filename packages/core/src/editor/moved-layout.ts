import type { EditorContext } from './types'

/**
 * Lays out what follows from a layer's new place. One that lies straight on the page takes along
 * all it holds as it is, and nothing around it follows: dropping a page of screens laid each of
 * them out again.
 */
export function runMovedLayout(
  ctx: Pick<EditorContext, 'graph' | 'runLayoutForNode'>,
  id: string
): void {
  const parentId = ctx.graph.getNode(id)?.parentId
  if (parentId && ctx.graph.getNode(parentId)?.type === 'CANVAS') return
  ctx.runLayoutForNode(id)
}
