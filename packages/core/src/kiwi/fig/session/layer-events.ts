import type { SceneGraph } from '@kalka/scene-graph'

/** Calls `changed` whenever layers come, go, move or change, until the function it gives is called. */
export function onLayerChange(graph: SceneGraph, changed: () => void): () => void {
  return graph.onNodeEvents({
    created: changed,
    // Without it, layers that load together would be told of one by one.
    loaded: changed,
    deleted: changed,
    updated: changed,
    reordered: changed,
    reparented: changed
  })
}
