import {
  getInstanceOverride,
  INSTANCE_SYNC_FIELDS,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { MaterializedInstance } from './materialize-instance'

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
