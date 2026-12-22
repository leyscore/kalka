import type { ComponentPropertyReferenceField, SceneGraph, SceneNode } from '@kalka/scene-graph'

/** A layer field that a component property sets, with the variant the layer is in. */
export interface ComponentBinding {
  nodeId: string
  node: SceneNode
  /** The layer's name. */
  name: string
  field: ComponentPropertyReferenceField
  /** Null in a component without variants. */
  variantId: string | null
  variantName: string | null
}

/** One layer as the user sees it: the same layer of every variant that has it. */
export interface ComponentBindingGroup {
  key: string
  name: string
  node: SceneNode
  bindings: ComponentBinding[]
}

type UngroupedBinding = Omit<ComponentBinding, 'variantId' | 'variantName'>

function parentOf(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  return node.parentId ? graph.getNode(node.parentId) : undefined
}

/** The variant of a component set that holds a layer, or that the layer is. */
function variantOf(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  return graph.closest(
    layer.id,
    (node) => node.type === 'COMPONENT' && parentOf(graph, node)?.type === 'COMPONENT_SET'
  )
}

/**
 * Where a layer sits inside its variant: the type and name of each layer on the way, and which of
 * its namesakes it is. Two variants' layers with the same path are the same layer to the user.
 */
function pathInVariant(graph: SceneGraph, layer: SceneNode, variant: SceneNode): string {
  const steps: [type: string, name: string, namesake: number][] = []
  let node: SceneNode | undefined = layer
  while (node && node.id !== variant.id) {
    const { id, type, name } = node
    const parent = parentOf(graph, node)
    const namesakes = parent
      ? graph.getChildren(parent.id).filter((peer) => peer.type === type && peer.name === name)
      : []
    steps.push([type, name, namesakes.findIndex((peer) => peer.id === id)])
    node = parent
  }
  return JSON.stringify(steps)
}

/** Gathers a property's bindings by layer, so a layer drawn in five variants shows once. */
export function groupComponentBindings(
  graph: SceneGraph,
  bindings: readonly UngroupedBinding[]
): ComponentBindingGroup[] {
  const groups = new Map<string, ComponentBindingGroup>()
  for (const { nodeId, node, name, field } of bindings) {
    const variant = variantOf(graph, node)
    const key = variant ? `${field}:${pathInVariant(graph, node, variant)}` : nodeId
    const group = groups.get(key) ?? { key, name, node, bindings: [] }
    const { id: variantId = null, name: variantName = null } = variant ?? {}
    group.bindings.push({ nodeId, node, name, field, variantId, variantName })
    groups.set(key, group)
  }
  return [...groups.values()]
}
