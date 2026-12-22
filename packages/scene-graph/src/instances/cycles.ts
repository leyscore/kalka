import type { SceneGraph } from '../'
import { componentDefinition, instanceMainComponent } from './main-component'

/** The components that a layer in `parentId` would be part of, directly or through an instance. */
function componentsAround(graph: SceneGraph, parentId: string): Set<string> {
  const components = new Set<string>()
  graph.closest(parentId, (layer) => {
    const isInstance = layer.type === 'INSTANCE'
    // An instance has copies of the components drawn in its own, which stand for those.
    const component = isInstance
      ? instanceMainComponent(graph, layer)
      : componentDefinition(graph, layer.id)
    // A deleted component is still what its instances show, and comes back with them.
    const id = component?.id ?? (isInstance ? layer.componentId : null)
    if (id) components.add(id)
    return false
  })
  return components
}

/**
 * Whether a layer put in `parentId` would bring a component inside itself, by what it holds or
 * what the instances in it show. What an instance holds is its component's, so its component
 * can't come into it either.
 */
export function createsComponentCycle(
  graph: SceneGraph,
  nodeId: string,
  parentId: string
): boolean {
  const around = componentsAround(graph, parentId)
  if (around.size === 0) return false
  // The set grows as it is read, with what each layer leads to.
  const reached = new Set([componentDefinition(graph, nodeId)?.id ?? nodeId])
  for (const id of reached) {
    if (around.has(id)) return true
    const layer = graph.getNode(id)
    if (layer?.type === 'INSTANCE' && layer.componentId) reached.add(layer.componentId)
    for (const childId of layer?.childIds ?? []) reached.add(childId)
  }
  return false
}

/** Whether `componentId` is a component that can have an instance in `parentId`. */
export function canCreateInstance(
  graph: SceneGraph,
  componentId: string,
  parentId: string
): boolean {
  const isComponent = graph.getNode(componentId)?.type === 'COMPONENT'
  return isComponent && !createsComponentCycle(graph, componentId, parentId)
}

/**
 * Where to put layers, or instances of components, meant for `parentId`: there, or in the nearest
 * layer around it where no component ends up inside itself. So pasting an instance in its own
 * component puts it next to the component, as in Figma.
 */
export function cycleSafeParent(
  graph: SceneGraph,
  parentId: string,
  nodeIds: readonly string[]
): string {
  const isSafe = (id: string) =>
    nodeIds.every((nodeId) => !createsComponentCycle(graph, nodeId, id))
  // A set takes nothing but variants, so it is no place to fall back to.
  const parent = graph.closest(
    parentId,
    ({ id, type }) => (id === parentId || type !== 'COMPONENT_SET') && isSafe(id)
  )
  return parent?.id ?? parentId
}
