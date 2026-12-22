import { type LayerBatch, LayerBatchWriter } from '@kalka/engine'

import type { InstanceOverrideState } from '../instance-overrides'
import type { SceneNode } from '../types'
import { layerFields, overridesToKeep } from './layer'

/**
 * Layers on their way to another thread's graph, packed as that graph will keep them: it takes
 * them in with `loadPackedNodes` without an object being made for each. Posting it copies what
 * is small; `batch.layers.buffer`, which holds nearly everything, can be transferred.
 */
export interface PackedLayers {
  /** Every layer's id, in order. */
  ids: string[]
  /** The layers not in `ids` that some of them go in. */
  parentIds: string[]
  /** The packed layers: those of `ids` with no entry in `objects`, in the same order. */
  batch: LayerBatch
  /** Instance overrides, which stay objects, by index in `ids`. */
  overrides: Map<number, InstanceOverrideState>
  /** The layers that cannot be packed, by index in `ids`. */
  objects: Map<number, SceneNode>
}

export function packLayers(nodes: Iterable<SceneNode>): PackedLayers {
  const writer = new LayerBatchWriter()
  const ids = new Set<string>()
  const parents = new Set<string>()
  const overrides: PackedLayers['overrides'] = new Map()
  const objects: PackedLayers['objects'] = new Map()
  for (const node of nodes) {
    const index = ids.size
    ids.add(node.id)
    if (node.parentId) parents.add(node.parentId)
    const fields = layerFields(node)
    if (fields && writer.add(node.id, fields)) {
      const kept = overridesToKeep(node)
      if (kept) overrides.set(index, kept)
    } else objects.set(index, node)
  }
  return {
    ids: [...ids],
    parentIds: [...parents].filter((id) => !ids.has(id)),
    batch: writer.finish(),
    overrides,
    objects
  }
}
