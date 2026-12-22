import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

/** Where a layer is in the tree: its parent, and its place in the parent's stack from the back. */
export interface TreePlace {
  parentId: string
  index?: number
}

export function placeInTree(ctx: EditorContext, node: SceneNode): Required<TreePlace> {
  const parentId = node.parentId ?? ctx.state.currentPageId
  return { parentId, index: ctx.graph.getNode(parentId)?.childIds.indexOf(node.id) ?? 0 }
}

/** Moves a layer to a place. Without an index it goes on top of a parent it was not in. */
export function putInTree(ctx: EditorContext, id: string, { parentId, index }: TreePlace) {
  ctx.graph.reparentNode(id, parentId)
  if (index === undefined || ctx.graph.getNode(parentId)?.childIds[index] === id) return
  ctx.graph.insertChildAt(id, parentId, index)
}
