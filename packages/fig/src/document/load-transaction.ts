import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { SceneDependencyClosure } from './dependency-closure'
import type { AssemblyState } from './materialize'

/** Runs something and gives the layers it adds, whether it ends well or not. */
function trackAdded(graph: SceneGraph): { added: ReadonlySet<string>; stop: () => void } {
  const added = new Set<string>()
  const stop = graph.observeNodeChanges({
    before: () => undefined,
    created: ({ id }) => added.add(id)
  })
  return { added, stop }
}

/** The layers there already that a load may write to: the pages, and what it reads again. */
function copyExisting(
  { graph, sources }: AssemblyState,
  { contentIds, ancestorIds }: SceneDependencyClosure
): Map<SceneNode, SceneNode> {
  const ids = [
    graph.rootId,
    ...graph.getPages(true).map(({ id }) => id),
    ...[...contentIds, ...ancestorIds].flatMap((sourceId) => sources.get(sourceId) ?? [])
  ]
  const nodes = new Set(ids.flatMap((id) => graph.getNode(id) ?? []))
  return new Map([...nodes].map((node) => [node, structuredClone(node)]))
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
  const { added, stop } = trackAdded(graph)

  const undo = (): void => {
    for (const id of added) {
      const node = graph.getNode(id)
      if (!node) continue
      listInstance(graph, node, false)
      graph.deleteNodeRaw(id)
    }
    for (const [node, copy] of copies) {
      listInstance(graph, node, false)
      graph.setNodeFieldsRaw(node.id, copy)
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
