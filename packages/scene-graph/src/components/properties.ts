import { uniqBy } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'

import type { SceneGraph } from '../index'
import { setInstanceOverride } from '../instance-overrides'
import { instanceMainComponent } from '../instances/main-component'
import { walkInstanceSources } from '../instances/source-walk'
import { randomHex } from '../random'
import { layersInside, parentOf } from '../tree'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyReferenceField,
  SceneNode
} from '../types'

/** A layer of an instance that one of the component's properties sets. */
export interface ComponentPropertyTarget {
  node: SceneNode
  /** What the property sets on it. */
  field: ComponentPropertyReferenceField
  /** The component's layer that it copies. */
  source: SceneNode
}

/** An id for a new property, in the form that all of Kalka's ways to make one share. */
export function createComponentPropertyId(): string {
  return `prop:${randomHex(8)}`
}

/** What defines an instance's properties: its component, after the set that the component is in. */
export function componentPropertyOwners(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  const component =
    instance.type === 'INSTANCE' ? instanceMainComponent(graph, instance) : undefined
  if (!component) return []
  const parent = parentOf(graph, component)
  return parent?.type === 'COMPONENT_SET' ? [parent, component] : [component]
}

/** The properties of an instance. When its set and its component both define one, the set's wins. */
export function componentPropertyDefinitions(
  graph: SceneGraph,
  instance: SceneNode
): ComponentPropertyDefinition[] {
  const owners = componentPropertyOwners(graph, instance)
  return uniqBy(
    owners.flatMap((owner) => owner.componentPropertyDefinitions),
    ({ id }) => id
  )
}

/**
 * The component that the value of an instance swap stands for, or null. It can be an id, a key in
 * a library or an id in the file it comes from; a set's id stands for its first variant.
 */
export function resolveComponentPropertyValue(graph: SceneGraph, value: string): SceneNode | null {
  const isComponent = ({ type }: SceneNode) => type === 'COMPONENT'
  const named = graph.getNode(value)
  if (named && isComponent(named)) return named
  const found =
    named?.type === 'COMPONENT_SET'
      ? graph.getChildren(named.id).find(isComponent)
      : graph
          .nodesOfType('COMPONENT')
          .find(({ componentKey, sourceLibraryKey, source }) =>
            [componentKey, sourceLibraryKey, source.id].includes(value)
          )
  return found ?? null
}

/** The first of the layers that a property sets. */
export function findComponentPropertyTarget(
  graph: SceneGraph,
  instance: SceneNode,
  propertyId: string
): ComponentPropertyTarget | null {
  return findComponentPropertyTargets(graph, instance, propertyId).at(0) ?? null
}

/** The layers of an instance that a property sets. Throws when a source has two copies in it. */
export function findComponentPropertyTargets(
  graph: SceneGraph,
  instance: SceneNode,
  propertyId: string
): ComponentPropertyTarget[] {
  const targets: ComponentPropertyTarget[] = []
  const collect = (source: SceneNode, node: SceneNode) => {
    const reference = source.componentPropertyReferences.find(
      (own) => own.propertyId === propertyId
    )
    if (reference) targets.push({ node, field: reference.field, source })
    return true
  }
  walkInstanceSources(graph, instance, collect, true)
  return targets
}

/**
 * Sets a property on an instance, and the layers that follow it. Each keeps what it was given as
 * an override, or else it would go back to the component's at the next sync.
 *
 * Returns what now has the value, the instance or the component swapped in, or null when nothing
 * was done: the instance or the component isn't there, or the property picks a variant, which
 * takes another component altogether.
 */
export function applyComponentPropertyValue(
  graph: SceneGraph,
  instanceId: string,
  { id, type }: ComponentPropertyDefinition,
  value: string
): SceneNode | null {
  const instance = graph.getNode(instanceId)
  if (instance?.type !== 'INSTANCE' || type === 'VARIANT') return null
  const { instanceOverrides } = instance
  const targets = findComponentPropertyTargets(graph, instance, id)
  const keep = (node: SceneNode, fields: Partial<SceneNode> & { sourceComponentId?: string }) => {
    for (const [field, kept] of Object.entries(fields))
      setInstanceOverride(instanceOverrides, instance.id, node.id, field, kept)
  }

  let component: SceneNode | null = null
  if (type === 'INSTANCE_SWAP') {
    component = resolveComponentPropertyValue(graph, value)
    if (!component) return null
  }
  for (const { node, field, source } of targets) {
    if (component && field === 'INSTANCE_SWAP' && node.type === 'INSTANCE') {
      graph.swapInstanceComponent(node.id, component.id)
      keep(node, {
        name: component.name,
        componentId: component.id,
        sourceComponentId: source.id
      })
      graph.updateNode(instance.id, { instanceOverrides })
    } else if (type === 'TEXT' && field === 'TEXT' && node.type === 'TEXT') {
      graph.updateNode(node.id, { text: value })
      keep(node, { text: value })
    } else if (type === 'BOOLEAN' && field === 'VISIBLE') {
      const visible = value === 'true'
      graph.updateNode(node.id, { visible })
      keep(node, { visible })
    }
  }
  graph.updateNode(instance.id, {
    componentPropertyAssignments: {
      ...instance.componentPropertyAssignments,
      [id]: component?.id ?? value
    }
  })
  return component ?? instance
}

/**
 * Takes a property away from a component or a set, along with what its layers, its variants and
 * its instances hold for it. Returns whether there is such a component.
 */
export function removeComponentProperty(
  graph: SceneGraph,
  ownerId: string,
  propertyId: string
): boolean {
  const owner = graph.getNode(ownerId)
  if (owner?.type !== 'COMPONENT' && owner?.type !== 'COMPONENT_SET') return false
  graph.updateNode(owner.id, {
    componentPropertyDefinitions: owner.componentPropertyDefinitions.filter(
      ({ id }) => id !== propertyId
    )
  })
  const componentIds = owner.type === 'COMPONENT_SET' ? [owner.id, ...owner.childIds] : [owner.id]
  const instances = graph
    .nodesOfType('INSTANCE')
    .filter(({ componentId }) => componentId !== null && componentIds.includes(componentId))
  for (const node of new Set([owner, ...layersInside(graph, owner), ...instances])) {
    const { componentPropertyReferences: references, componentPropertyAssignments } = node
    const kept = references.filter((reference) => reference.propertyId !== propertyId)
    if (kept.length < references.length)
      graph.updateNode(node.id, { componentPropertyReferences: kept })
    if (node.type === 'INSTANCE' && propertyId in componentPropertyAssignments) {
      graph.updateNode(node.id, {
        componentPropertyAssignments: omit(componentPropertyAssignments, [propertyId])
      })
    }
  }
  return true
}
