import type { SceneNode } from '@kalka/scene-graph'

import type { SceneDependencyClosure } from './dependency-closure'
import type { AssemblyState } from './materialize'

/** Roll back selected-page mutations without cloning unrelated document payloads. */
export function loadPageTransaction(
  state: AssemblyState,
  closure: SceneDependencyClosure,
  action: () => void
): void {
  const { graph } = state
  // Only the layers the load adds are rolled back, so watch for them rather than list the graph.
  const createdIds = new Set<string>()
  const snapshots = new Map<string, SceneNode>()
  // The other pages of the document stay as they are, save one a layer goes in: kept as that
  // happens. Copying each of them for each page took most of the time a document of hundreds
  // of pages loads in.
  const stopWatching = graph.observeNodeChanges({
    before: (node) => {
      if (node.type === 'CANVAS' && !snapshots.has(node.id) && !createdIds.has(node.id))
        snapshots.set(node.id, structuredClone(node))
    },
    created: (node) => createdIds.add(node.id)
  })
  const candidateIds = new Set([graph.rootId])
  for (const source of [...closure.contentIds, ...closure.ancestorIds]) {
    const id = state.sources.get(source)
    if (id) candidateIds.add(id)
  }
  for (const id of candidateIds) {
    const node = graph.getNode(id)
    if (node) snapshots.set(id, structuredClone(node))
  }
  const sources = new Map(state.sources)
  const components = new Map(state.components)
  const componentIds = new Map(state.componentIds)
  const sizes = new Set(state.savedSizeNodes)
  const nextImportedId = state.nextImportedId
  graph.withBufferedEvents(() => {
    try {
      action()
    } catch (error) {
      stopWatching()
      for (const id of createdIds) {
        const node = graph.getNode(id)
        if (!node) continue
        if (node.componentId) graph.instanceIndex.get(node.componentId)?.delete(id)
        graph.deleteNodeRaw(id)
      }
      for (const [id, snapshot] of snapshots) {
        const node = graph.getNode(id)
        if (!node) continue
        if (node.componentId) graph.instanceIndex.get(node.componentId)?.delete(node.id)
        graph.setNodeFieldsRaw(node.id, snapshot)
        if (node.type === 'INSTANCE' && node.componentId) {
          const entries = graph.instanceIndex.get(node.componentId) ?? new Set<string>()
          entries.add(node.id)
          graph.instanceIndex.set(node.componentId, entries)
        }
      }
      state.sources = sources
      state.components = components
      state.componentIds = componentIds
      state.savedSizeNodes = sizes
      state.nextImportedId = nextImportedId
      for (const [id, entries] of graph.instanceIndex)
        if (!entries.size) graph.instanceIndex.delete(id)
      graph.clearAbsPosCache()
      throw error
    } finally {
      stopWatching()
    }
  })
}
