import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

/** The selected layers, in the order they were selected. */
export function selectedLayers(ctx: EditorContext): SceneNode[] {
  return Array.from(ctx.state.selectedIds).flatMap((id) => ctx.graph.getNode(id) ?? [])
}

/** The parent all these layers have, or null when they are not siblings. */
export function sharedParent(ctx: EditorContext, layers: readonly SceneNode[]): string | null {
  const parents = new Set(layers.map((layer) => layer.parentId ?? ctx.state.currentPageId))
  const [parentId] = parents
  return parents.size === 1 ? parentId : null
}

/**
 * The layers a command replaces with one: those not inside another of them, with their parent.
 * Null when one is locked or they are not siblings.
 */
export function replaceableSiblings(ctx: EditorContext, layers: readonly SceneNode[]) {
  const ids = new Set(layers.map((layer) => layer.id))
  const siblings = layers.filter(({ parentId }) => parentId === null || !ids.has(parentId))
  if (siblings.some((layer) => layer.locked)) return null
  const parentId = sharedParent(ctx, siblings)
  const parent = parentId ? ctx.graph.getNode(parentId) : undefined
  return parent ? { siblings, parent } : null
}
