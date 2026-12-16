import { shallowRef, toRaw } from 'vue'

import type { SceneGraph } from '@kalka/scene-graph'

/**
 * Counts changes to one field of a graph's root, wherever they come from: a panel, an agent's
 * tool, a document read from disk. Such fields (comments, the project's memory) are written
 * outside the design, so nothing else redraws; a computed that reads the count follows them.
 */
export function rootFieldRevision(field: string): (graph: SceneGraph) => { value: number } {
  const revisions = new WeakMap<SceneGraph, ReturnType<typeof shallowRef<number>>>()
  return (reached) => {
    const graph = toRaw(reached)
    let revision = revisions.get(graph)
    if (!revision) {
      const counter = shallowRef(0)
      revision = counter
      revisions.set(graph, counter)
      graph.onNodeEvents({
        updated: (id, changes) => {
          if (id === graph.rootId && field in changes) counter.value++
        }
      })
    }
    return revision
  }
}
