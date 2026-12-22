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

/** The instances that own `target`, nearest first, starting with `target` when it is one. */
function owningInstances(graph: SceneGraph, target: SceneNode): SceneNode[] {
  const owners: SceneNode[] = []
  let parent = target.parentId ? graph.getNode(target.parentId) : undefined
  while (parent) {
    if (parent.type === 'INSTANCE') owners.push(parent)
    parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
  }
  if (target.type === 'INSTANCE') owners.unshift(target)
  return owners
}

/**
 * The component layers `target` syncs from, one per owning instance: the layer the owner maps it
 * to, or its own component.
 */
export function syncSourceLayers(graph: SceneGraph, target: SceneNode): SceneNode[] {
  const sources: SceneNode[] = []
  for (const owner of owningInstances(graph, target)) {
    const mapped = getInstanceOverride(
      owner.instanceOverrides,
      owner.id,
      target.id,
      'sourceComponentId'
    )
    const sourceId = typeof mapped === 'string' ? mapped : target.componentId
    const source = sourceId ? graph.getNode(sourceId) : undefined
    if (source) sources.push(source)
  }
  return sources
}

/** Apply live component edits to new occurrences, never repaint or resync existing pages. */
export function reconcileLiveComponentEdits(
  graph: SceneGraph,
  materialized: MaterializedInstance
): void {
  graph.preserveSourceMetadataDuring(() => {
    for (const target of materialized.nodes.values()) {
      const owners = owningInstances(graph, target)
      const protectedFields = new Set<string>()
      for (const owner of owners) {
        const fields =
          owner.id === target.id
            ? owner.instanceOverrides.self
            : owner.instanceOverrides.descendants.get(target.id)
        for (const field of fields?.keys() ?? []) protectedFields.add(field)
      }
      const updates: Partial<SceneNode> = {}
      for (const source of syncSourceLayers(graph, target)) {
        for (const field of INSTANCE_SYNC_FIELDS) {
          if (!source.source.editedFields.includes(field) || protectedFields.has(field)) continue
          Object.assign(updates, { [field]: structuredClone(source[field]) })
        }
      }
      if (Object.keys(updates).length) graph.updateNode(target.id, updates)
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
