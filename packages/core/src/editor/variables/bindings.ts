import {
  cloneInstanceOverrideState,
  findInstanceAncestor,
  variableBindingOwner,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/**
 * What removing the variables in `ids` takes off the layers bound to them: the bindings, and the
 * overrides the removal records on the instances around them. Call the result to give it back.
 */
export function keepBindingsTo(graph: SceneGraph, ids: readonly string[]): () => void {
  const removed = new Set(ids)
  const layers = new Map<string, Pick<SceneNode, 'boundVariables' | 'variableBindingScales'>>()
  const owners = new Map<string, SceneNode['instanceOverrides']>()
  for (const node of graph.nodesSetting('boundVariables')) {
    if (!Object.values(node.boundVariables).some((id) => removed.has(id))) continue
    layers.set(node.id, {
      boundVariables: { ...node.boundVariables },
      variableBindingScales: { ...node.variableBindingScales }
    })
    for (const owner of [variableBindingOwner(graph, node), findInstanceAncestor(graph, node.id)])
      if (owner) owners.set(owner.id, cloneInstanceOverrideState(owner.instanceOverrides))
  }
  return () => {
    for (const [id, overrides] of owners)
      graph.updateNode(id, { instanceOverrides: cloneInstanceOverrideState(overrides) })
    for (const [id, bindings] of layers) graph.updateNode(id, structuredClone(bindings))
  }
}
