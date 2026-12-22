import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'

import { restoreSubtree } from './subtree'

/** A page and all its layers as they were, the page first. */
export type PageSnapshot = Map<string, SceneNode>

/** The page in a snapshot, which comes first. */
export function pageOfSnapshot(snapshot: PageSnapshot): SceneNode | undefined {
  const [page] = snapshot.values()
  return page
}

/** Gives a page back the layers it had, whichever page is on screen. */
export function restorePageFromSnapshot(ctx: EditorContext, snapshot: PageSnapshot): void {
  const { graph, state } = ctx
  const past = pageOfSnapshot(snapshot)
  const page = past && graph.getNode(past.id)
  if (!page) return
  for (const id of Array.from(page.childIds)) graph.deleteNode(id)
  // A layer moved to another page since then stays there; the one that comes back here is its own.
  const moved = new Set(Array.from(snapshot.keys()).filter((id) => graph.hasNode(id)))
  for (const id of past.childIds) restoreSubtree(graph, snapshot, id, page.id, moved)
  graph.clearAbsPosCache()
  computeAllLayouts(graph, page.id)
  if (state.currentPageId === page.id) {
    state.hoveredNodeId = null
    ctx.setSelectedIds(new Set())
  }
  ctx.requestRender()
}
