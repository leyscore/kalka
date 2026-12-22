import type { SceneGraph } from '@kalka/scene-graph'

import type { ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

/** Makes a copied layer and all it holds under `parentId`, noting in `made` the id each gets. */
export function createCopiedTree(
  graph: SceneGraph,
  tree: ClipboardNodeTree,
  parentId: string,
  made: Map<string, string>
): string {
  const { id, children, childIds: _, parentId: _from, ...fields } = tree
  const layer = graph.createNode(tree.type, parentId, { ...structuredClone(fields), childIds: [] })
  made.set(id, layer.id)
  for (const child of children ?? []) createCopiedTree(graph, child, layer.id, made)
  return layer.id
}

/** Makes copies follow the copies of their components, and keep their overrides on their own layers. */
export function linkCopies(graph: SceneGraph, made: ReadonlyMap<string, string>) {
  const copyOf = (id: string) => made.get(id) ?? id
  for (const id of made.values()) {
    const layer = graph.getNode(id)
    if (!layer) continue
    const { self, descendants } = layer.instanceOverrides
    const overridden = Array.from(
      descendants,
      ([layerId, fields]) => [copyOf(layerId), fields] as const
    )
    graph.updateNode(id, {
      componentId: layer.componentId && copyOf(layer.componentId),
      instanceOverrides: { self, descendants: new Map(overridden) }
    })
  }
}
