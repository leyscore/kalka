import type { InstanceOccurrence } from '#fig/instance-overrides/occurrence/types'
import type { MaterializedComponentOccurrence } from '#fig/instance-overrides/source-children'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

interface CheckpointLayer {
  /** The records that lead to it from the component, whatever the layers are called since. */
  path: string[]
  nodeId: string
  mainComponentId: string | null
}

/** Which layer of a graph each layer of a component became, to go on from in another session. */
export interface ComponentCheckpoint {
  rootId: string
  nodes: CheckpointLayer[]
}

export function checkpointComponent({
  occurrence: root,
  materialized
}: MaterializedComponentOccurrence): ComponentCheckpoint {
  if (!materialized.nodes.has(root)) throw new Error('Missing checkpoint occurrence')
  const nodes: CheckpointLayer[] = []
  const save = (layer: InstanceOccurrence, path: string[]): void => {
    const node = materialized.nodes.get(layer)
    // Deleted before an earlier checkpoint, which does not have it either.
    if (!node) return
    nodes.push({ path, nodeId: node.id, mainComponentId: layer.mainComponentId })
    const saved = new Set<string>()
    for (const child of layer.children) {
      const { sourceId } = child
      if (saved.has(sourceId)) throw new Error(`Ambiguous checkpoint child ${sourceId}`)
      saved.add(sourceId)
      save(child, [...path, sourceId])
    }
  }
  save(root, [])
  return { rootId: materialized.root.id, nodes }
}

/** The layers under one, by the records that lead to them; the last wins where two have the same. */
function layersByPath(graph: SceneGraph, root: SceneNode): Map<string, SceneNode> {
  const layers = new Map<string, SceneNode>()
  const add = (node: SceneNode, path: readonly string[]): void => {
    layers.set(path.join('/'), node)
    for (const child of graph.getChildren(node.id))
      if (child.source.id) add(child, [...path, child.source.id])
  }
  add(root, [])
  return layers
}

function layerAt(root: InstanceOccurrence, path: readonly string[]): InstanceOccurrence {
  return path.reduce((layer, id) => {
    const named = layer.children.filter(({ sourceId }) => sourceId === id)
    if (named.length !== 1) throw new Error(`Invalid checkpoint source path ${id}`)
    return named[0]
  }, root)
}

/** Finds the layers of a component again in a graph, where some may have been deleted since. */
export function restoreComponentCheckpoint(
  graph: SceneGraph,
  occurrence: InstanceOccurrence,
  { rootId, nodes: saved }: ComponentCheckpoint
): MaterializedComponentOccurrence {
  const root = graph.getNode(rootId)
  if (!root) throw new Error(`Missing resumed component ${rootId}`)
  const present = layersByPath(graph, root)
  const nodes = new Map<InstanceOccurrence, SceneNode>()
  for (const { path, nodeId, mainComponentId } of saved) {
    const layer = layerAt(occurrence, path)
    const node = graph.getNode(nodeId) ?? present.get(path.join('/'))
    if (!node) continue
    if (layer.mainComponentId !== mainComponentId || nodes.has(layer))
      throw new Error(`Invalid checkpoint occurrence ${nodeId}`)
    nodes.set(layer, node)
  }
  if (nodes.get(occurrence) !== root) throw new Error('Invalid checkpoint root')
  return { occurrence, materialized: { root, nodes } }
}
