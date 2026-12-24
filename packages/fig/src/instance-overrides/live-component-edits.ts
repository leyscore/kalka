import {
  getInstanceOverride,
  INSTANCE_SYNC_FIELDS,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { MaterializedInstance } from './materialize-instance'
import { occurrences } from './occurrence/path'
import type { InstanceOccurrence } from './occurrence/types'
import type { MaterializedComponentOccurrence } from './source-children'

/** The instances whose changes reach a layer: itself, when it is one, then those it is in. */
function instancesAround(graph: SceneGraph, layer: SceneNode): SceneNode[] {
  const instances: SceneNode[] = []
  for (
    let node: SceneNode | undefined = layer;
    node;
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  )
    if (node.type === 'INSTANCE') instances.push(node)
  return instances
}

function sourcesIn(
  graph: SceneGraph,
  instances: readonly SceneNode[],
  { id, componentId }: SceneNode
): SceneNode[] {
  return instances.flatMap((instance) => {
    const { instanceOverrides } = instance
    const mapped = getInstanceOverride(instanceOverrides, instance.id, id, 'sourceComponentId')
    return graph.getNode(typeof mapped === 'string' ? mapped : (componentId ?? '')) ?? []
  })
}

/**
 * The layers of components that a layer follows, one for each instance around it, the nearest
 * first.
 */
export function syncSourceLayers(graph: SceneGraph, layer: SceneNode): SceneNode[] {
  return sourcesIn(graph, instancesAround(graph, layer), layer)
}

/** The fields instances set on a layer, which it does not take from its component. */
function claimedFields(instances: readonly SceneNode[], { id }: SceneNode): ReadonlySet<string> {
  return new Set(
    instances.flatMap(({ id: instanceId, instanceOverrides: { self, descendants } }) => [
      ...((instanceId === id ? self : descendants.get(id))?.keys() ?? [])
    ])
  )
}

/**
 * Makes instances just read from the file show what was changed in their components since it was
 * opened. Those there already have it.
 */
export function reconcileLiveComponentEdits(
  graph: SceneGraph,
  { nodes }: MaterializedInstance
): void {
  graph.preserveSourceMetadataDuring(() => {
    for (const layer of nodes.values()) {
      const instances = instancesAround(graph, layer)
      const claimed = claimedFields(instances, layer)
      const changes: Partial<SceneNode> = {}
      for (const component of sourcesIn(graph, instances, layer)) {
        const edited = new Set(component.source.editedFields)
        for (const field of INSTANCE_SYNC_FIELDS)
          if (edited.has(field) && !claimed.has(field))
            Object.assign(changes, { [field]: structuredClone(component[field]) })
      }
      if (Object.keys(changes).length > 0) graph.updateNode(layer.id, changes)
    }
  })
}

/** Whether a component's layers are not those it was read with, or have other values. */
function wasEdited(
  graph: SceneGraph,
  { occurrence, materialized: { nodes } }: MaterializedComponentOccurrence
): boolean {
  for (const read of occurrences(occurrence)) {
    const layer = graph.getNode(nodes.get(read)?.id ?? '')
    if (!layer || layer.source.editedFields.length > 0) return true
    const isWhole =
      layer.childIds.length === read.children.length &&
      read.children.every((child, place) => nodes.get(child)?.id === layer.childIds[place])
    if (!isWhole) return true
  }
  return false
}

/**
 * Finds the instances just read that show a component edited since the file was opened, and those
 * around them. The nested ones come first, as the instance around them copies what those became.
 * The others keep the sizes Figma saved, which a sync would work out again.
 */
export function createEditedInstanceFinder(
  graph: SceneGraph,
  components: ReadonlyMap<string, MaterializedComponentOccurrence>
): (root: InstanceOccurrence, instance: MaterializedInstance) => string[] {
  const edited = new Map<string, boolean>()
  const isEdited = (id: string): boolean => {
    const component = components.get(id)
    const known = edited.get(id) ?? (component !== undefined && wasEdited(graph, component))
    edited.set(id, known)
    return known
  }
  return (root, { nodes }) => {
    const found: string[] = []
    const visit = (layer: InstanceOccurrence): boolean => {
      const isAround = layer.children.map(visit).includes(true)
      const { mainComponentId } = layer
      if (mainComponentId === null) return isAround
      if (!isAround && !isEdited(mainComponentId)) return false
      const instance = nodes.get(layer)
      if (instance?.componentId) found.push(instance.id)
      return true
    }
    visit(root)
    return found
  }
}
