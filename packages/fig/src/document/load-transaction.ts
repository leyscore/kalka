import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { SceneDependencyClosure } from './dependency-closure'
import type { AssemblyState } from './materialize'

/**
 * Watches a load: `added` gets the layers it adds, and `copies` a page the document had, just
 * before the load changes it. Most loads leave the other pages alone, and copying them all for
 * each page took most of the time a document of hundreds of pages opened in.
 */
function watchLoad(
  graph: SceneGraph,
  copies: Map<string, SceneNode>
): { added: ReadonlySet<string>; stop: () => void } {
  const added = new Set<string>()
  const stop = graph.observeNodeChanges({
    before: (node) => {
      if (node.type === 'CANVAS' && !copies.has(node.id) && !added.has(node.id))
        copies.set(node.id, structuredClone(node))
    },
    created: ({ id }) => added.add(id)
  })
  return { added, stop }
}

/** Copies, by layer id, of what a load reads again, which it may write to unwatched. */
function copyExisting(
  { graph, sources }: AssemblyState,
  { contentIds, ancestorIds }: SceneDependencyClosure
): Map<string, SceneNode> {
  const copies = new Map<string, SceneNode>()
  const saved = [...contentIds, ...ancestorIds].flatMap((sourceId) => sources.get(sourceId) ?? [])
  for (const id of new Set([graph.rootId, ...saved])) {
    const node = graph.getNode(id)
    if (node) copies.set(id, structuredClone(node))
  }
  return copies
}

/** Lists an instance under the component it shows, or takes it off that list. */
function listInstance({ instanceIndex }: SceneGraph, node: SceneNode, isListed: boolean): void {
  const { id, type, componentId } = node
  if (!componentId) return
  const instances = instanceIndex.get(componentId)
  if (!isListed) instances?.delete(id)
  else if (instances) instances.add(id)
  else if (type === 'INSTANCE') instanceIndex.set(componentId, new Set([id]))
}

/**
 * Runs a load of some pages. If it fails, the graph is as it was before, with the same layer
 * objects, and no one is told of anything.
 */
export function loadPageTransaction(
  state: AssemblyState,
  closure: SceneDependencyClosure,
  load: () => void
): void {
  const { graph, nextImportedId } = state
  const before = {
    nextImportedId,
    sources: new Map(state.sources),
    components: new Map(state.components),
    componentIds: new Map(state.componentIds),
    savedSizeNodes: new Set(state.savedSizeNodes)
  }
  const copies = copyExisting(state, closure)
  const { added, stop } = watchLoad(graph, copies)

  const undo = (): void => {
    for (const id of added) {
      const node = graph.getNode(id)
      if (!node) continue
      listInstance(graph, node, false)
      graph.deleteNodeRaw(id)
    }
    for (const [id, copy] of copies) {
      const node = graph.getNode(id)
      if (!node) continue
      listInstance(graph, node, false)
      graph.setNodeFieldsRaw(id, copy)
      if (node.type === 'INSTANCE') listInstance(graph, node, true)
    }
    for (const [componentId, instances] of graph.instanceIndex)
      if (instances.size === 0) graph.instanceIndex.delete(componentId)
    graph.clearAbsPosCache()
    Object.assign(state, before)
  }

  graph.withBufferedEvents(() => {
    try {
      load()
    } catch (error) {
      stop()
      undo()
      throw error
    } finally {
      stop()
    }
  })
}
