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

function withoutElements(tree: ClipboardNodeTree): ClipboardNodeTree {
  return { ...tree, writtenElement: null, children: tree.children?.map(withoutElements) }
}

/** A copy to put inside another layer, where only an artboard has code: its layers alone. */
export function withoutOwnCode(tree: ClipboardNodeTree): ClipboardNodeTree {
  return tree.written ? { ...withoutElements(tree), written: null } : tree
}

/**
 * The copies that follow a copy of what they showed. A layer inside an instance shows one of the
 * instance's component, so it follows only where the instance does: copied along with some layers
 * of its component, but not the component itself, an instance goes on showing the original.
 */
function followingCopies(graph: SceneGraph, made: ReadonlyMap<string, string>): Set<string> {
  const copies = new Set(made.values())
  const following = new Set<string>()
  // A layer comes after those around it, so its instance is decided by then.
  for (const id of copies) {
    const layer = graph.getNode(id)
    const shown = graph.getNode(made.get(layer?.componentId ?? '') ?? '')
    if (!layer || !shown) continue
    const around = layer.parentId
      ? graph.closest(layer.parentId, ({ type }) => type === 'INSTANCE')
      : undefined
    const isMain = layer.type === 'INSTANCE' && shown.type === 'COMPONENT'
    if (isMain || !around || !copies.has(around.id) || following.has(around.id)) following.add(id)
  }
  return following
}

/** Makes copies follow the copies of their components, and keep their overrides on their own layers. */
export function linkCopies(graph: SceneGraph, made: ReadonlyMap<string, string>) {
  const copyOf = (id: string) => made.get(id) ?? id
  const following = followingCopies(graph, made)
  for (const id of made.values()) {
    const layer = graph.getNode(id)
    if (!layer) continue
    const { self, descendants } = layer.instanceOverrides
    const overridden = Array.from(
      descendants,
      ([layerId, fields]) => [copyOf(layerId), fields] as const
    )
    graph.updateNode(id, {
      componentId:
        layer.componentId && following.has(id) ? copyOf(layer.componentId) : layer.componentId,
      instanceOverrides: { self, descendants: new Map(overridden) }
    })
  }
}
