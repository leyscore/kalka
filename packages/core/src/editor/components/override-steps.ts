import {
  cloneInstanceOverrideState,
  findInstanceAncestor,
  setInstanceOverride,
  type InstanceOverrideState,
  type SceneGraph
} from '@kalka/scene-graph'

/**
 * Records `field` of the layer `id` as edited on the instance it is in, if any, so the component
 * no longer changes it there. Returns the steps that undo and redo the record.
 */
export function recordOverrideSteps(
  graph: SceneGraph,
  id: string,
  field: 'visible' | 'locked' | 'name'
) {
  const owner = findInstanceAncestor(graph, id)
  if (!owner) return { forward: () => undefined, inverse: () => undefined }
  const before = cloneInstanceOverrideState(owner.instanceOverrides)
  const after = cloneInstanceOverrideState(before)
  setInstanceOverride(after, owner.id, id, field, true)
  const take = (overrides: InstanceOverrideState) =>
    graph.updateNode(owner.id, { instanceOverrides: cloneInstanceOverrideState(overrides) })
  take(after)
  return { forward: () => take(after), inverse: () => take(before) }
}
