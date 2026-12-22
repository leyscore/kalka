import * as instances from '@kalka/scene-graph'
import type { SceneGraph } from '@kalka/scene-graph'

/** Marks fields of a layer as changed in its instance, if any; `forget` takes the marks back. */
export function overrideEdit(graph: SceneGraph, layerId: string, fields: readonly string[]) {
  const ownerId = instances.findInstanceAncestor(graph, layerId)?.id
  const kept = graph.getNode(ownerId ?? '')?.instanceOverrides
  const before = kept && instances.cloneInstanceOverrideState(kept)
  return {
    mark: () => instances.recordInstanceOverride(graph, layerId, fields),
    forget: () => {
      if (!ownerId || !before) return
      const instanceOverrides = instances.cloneInstanceOverrideState(before)
      graph.updateNode(ownerId, { instanceOverrides })
    }
  }
}
