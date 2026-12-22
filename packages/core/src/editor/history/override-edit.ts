import {
  cloneInstanceOverrideState,
  findInstanceAncestor,
  recordInstanceOverride,
  type SceneGraph
} from '@kalka/scene-graph'

/** Marks fields of a layer as changed in its instance, if any; `forget` takes the marks back. */
export function overrideEdit(graph: SceneGraph, layerId: string, fields: readonly string[]) {
  const ownerId = findInstanceAncestor(graph, layerId)?.id
  const kept = graph.getNode(ownerId ?? '')?.instanceOverrides
  const before = kept && cloneInstanceOverrideState(kept)
  return {
    mark: () => recordInstanceOverride(graph, layerId, fields),
    forget: () => {
      if (!ownerId || !before) return
      const instanceOverrides = cloneInstanceOverrideState(before)
      graph.updateNode(ownerId, { instanceOverrides })
    }
  }
}
