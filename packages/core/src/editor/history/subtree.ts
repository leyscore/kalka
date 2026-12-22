import { omit } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** Copies of layers by id. */
export type LayerCopies = ReadonlyMap<string, SceneNode>

/** Copies layers and all they hold, each before what it holds. */
export function snapshotSubtree(graph: SceneGraph, ...rootIds: string[]): Map<string, SceneNode> {
  const copies = new Map<string, SceneNode>()
  const waiting = rootIds.toReversed()
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    const layer = graph.getNode(id)
    if (!layer) continue
    copies.set(id, structuredClone(layer))
    waiting.push(...layer.childIds.toReversed())
  }
  return copies
}

/** The copies of each layer in turn: one that is also held by another of them comes twice. */
export function collectSubtrees(graph: SceneGraph, rootIds: readonly string[]): SceneNode[] {
  return rootIds.flatMap((id) => Array.from(snapshotSubtree(graph, id).values()))
}

/**
 * Makes a copied layer again on top of `parentId`, with all it held; false without a copy. Layers
 * get the ids they had, except those in `taken`, which get new ones.
 */
export function restoreSubtree(
  graph: SceneGraph,
  copies: LayerCopies,
  id: string,
  parentId: string,
  taken?: ReadonlySet<string>
): boolean {
  const copy = copies.get(id)
  if (!copy) return false
  const layer = { ...copy, parentId, childIds: [] }
  const made = graph.createNode(copy.type, parentId, taken?.has(id) ? omit(layer, ['id']) : layer)
  for (const childId of copy.childIds) restoreSubtree(graph, copies, childId, made.id, taken)
  return true
}
