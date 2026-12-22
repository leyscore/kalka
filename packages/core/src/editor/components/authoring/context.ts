import {
  componentPropertyDefinitions,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { getNodeEditCapability } from '#core/editor/capabilities'

import { offeredFields, type ExposableComponentField } from './fields'

/** Whether component properties can be defined on this layer. */
export const definesProperties = (node: SceneNode | undefined): node is SceneNode =>
  node?.type === 'COMPONENT' || node?.type === 'COMPONENT_SET'

/** The set around a variant. */
function setAround(graph: SceneGraph, component: SceneNode): SceneNode | undefined {
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? parent : undefined
}

/**
 * Where the properties of a layer in a main component are defined: `owner`, its set or else the
 * component, takes new ones. Null for a layer of an instance, which belongs to the instance's own
 * component and not to the one around it.
 */
export function componentAuthoringContext(graph: SceneGraph, nodeId: string) {
  const node = graph.getNode(nodeId)
  if (!node) return null
  const component = definesProperties(node)
    ? node
    : node.parentId &&
      graph.closest(node.parentId, ({ type }) => type === 'COMPONENT' || type === 'INSTANCE')
  if (!component || component.type === 'INSTANCE') return null
  const set = setAround(graph, component)
  return {
    node,
    component,
    owner: set ?? component,
    owners: set ? [set, component] : [component],
    fields: component === node ? [] : offeredFields(node),
    editable: getNodeEditCapability(graph, nodeId).editable
  }
}

/** The layers a component draws itself, parents first: an instance, but not what is in it. */
export function ownLayers(graph: SceneGraph, componentId: string): SceneNode[] {
  return graph
    .getChildren(componentId)
    .flatMap((layer) => [layer, ...(layer.type === 'INSTANCE' ? [] : ownLayers(graph, layer.id))])
}

/** The layers a property of a main component drives, and what of each. */
export function componentPropertySources(graph: SceneGraph, ownerId: string, propertyId: string) {
  return ownLayers(graph, ownerId).flatMap((node) =>
    node.componentPropertyReferences.flatMap(({ propertyId: id, field }) =>
      id === propertyId && field !== 'SLOT_CONTENT'
        ? [{ node, field: field satisfies ExposableComponentField }]
        : []
    )
  )
}

/** Whether instances of the component show another property beside this one under its name. */
export function isPropertyNameTaken(
  graph: SceneGraph,
  owner: SceneNode,
  wanted: Partial<Pick<ComponentPropertyDefinition, 'id' | 'name'>>
): boolean {
  const variants =
    owner.type === 'COMPONENT_SET'
      ? graph.getChildren(owner.id).filter(({ type }) => type === 'COMPONENT')
      : []
  return [owner, setAround(graph, owner), ...variants].some((scope) =>
    scope?.componentPropertyDefinitions.some(
      ({ id, name }) => id !== wanted.id && name === wanted.name
    )
  )
}

/** The instance around a layer whose component defines the property that drives it. */
export function instanceOfProperty(
  graph: SceneGraph,
  layer: SceneNode,
  propertyId: string
): { instance: SceneNode; definition: ComponentPropertyDefinition } | null {
  const definitionOn = (instance: SceneNode) =>
    componentPropertyDefinitions(graph, instance).find(({ id }) => id === propertyId)
  const instance =
    layer.parentId &&
    graph.closest(layer.parentId, (node) => node.type === 'INSTANCE' && !!definitionOn(node))
  const definition = instance ? definitionOn(instance) : undefined
  return instance && definition ? { instance, definition } : null
}
