import type { SceneNode } from '@kalka/scene-graph'

import { acceptsChildren, prepareSlotEdits } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'

/** The selected layers, in the order they were selected. */
export function selectedLayers(ctx: EditorContext): SceneNode[] {
  return Array.from(ctx.state.selectedIds).flatMap((id) => ctx.graph.getNode(id) ?? [])
}

/** These layers without those whose parent is among them, which go wherever it does. */
export function outermost(layers: readonly SceneNode[]): SceneNode[] {
  const ids = new Set(layers.map((layer) => layer.id))
  return layers.filter(({ parentId }) => parentId === null || !ids.has(parentId))
}

/** The parent all these layers have, or null when they are not siblings. */
export function sharedParent(ctx: EditorContext, layers: readonly SceneNode[]): string | null {
  const parents = new Set(layers.map((layer) => layer.parentId ?? ctx.state.currentPageId))
  const [parentId] = parents
  return parents.size === 1 ? parentId : null
}

/**
 * The layers a command replaces with one: those not inside another of them, with their parent.
 * Null when one is locked, they are not siblings, or they sit in the locked part of an instance.
 */
export function replaceableSiblings(ctx: EditorContext, layers: readonly SceneNode[]) {
  const siblings = outermost(layers)
  if (siblings.some((layer) => layer.locked)) return null
  const parentId = sharedParent(ctx, siblings)
  const parent = parentId ? ctx.graph.getNode(parentId) : undefined
  const ids = siblings.map(({ id }) => id)
  return parent && acceptsChildren(ctx, parent.id, ids) ? { siblings, parent } : null
}

/**
 * Runs a command on the layers in the parent `id` as one undo step, which claims the slot of an
 * instance they are in first.
 */
export function editLayersIn<T>(ctx: EditorContext, id: string, label: string, edit: () => T) {
  return ctx.undo.runBatch(label, () => {
    prepareSlotEdits(ctx, [id])
    return edit()
  })
}
