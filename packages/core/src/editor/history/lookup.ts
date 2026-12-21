import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** Layers by id: the live graph's, or a map of those captured before an edit. */
export type NodeLookup = Pick<ReadonlyMap<string, SceneNode>, 'get' | 'size'>

/** The live graph seen as a lookup, so history code reads it like a captured map. */
export function liveNodes(graph: SceneGraph): NodeLookup {
  return {
    get: (id) => graph.getNode(id),
    get size() {
      return graph.nodeCount
    }
  }
}
