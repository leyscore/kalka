import { isEqual } from 'es-toolkit/predicate'

import { packLayers, type PackedLayers, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { LayerCodec, type SerializedNode } from '#core/kiwi/fig/parse/layers'

/** What loading a page did to the document of the thread that reads the file. */
export interface FigPopulationDelta {
  /** The new layers. They share what they hold with that document until this is posted. */
  created: SerializedNode[]
  /** The new layers instead of `created`, for a document that keeps its layers packed. */
  packed?: PackedLayers[]
  /** The fields that are no longer the same in the other layers, by layer. */
  updated: Array<[string, Partial<SceneNode>]>
  deleted: string[]
  instanceIndex: SceneGraph['instanceIndex']
}

/** The fields of `now` that differ from what they were. */
function changedFields(before: SceneNode, now: SceneNode): Partial<SceneNode> {
  const fields = new Set([...Object.keys(before), ...Object.keys(now)] as (keyof SceneNode)[])
  const changed = [...fields].filter(
    (field) => before[field] !== now[field] && !isEqual(before[field], now[field])
  )
  return Object.fromEntries(changed.map((field) => [field, now[field]]))
}

/** Follows what is done to a document, from now until `stop`. */
export function recordPopulation(graph: SceneGraph) {
  /** The layers there were, as they were before the first change to each. */
  const before = new Map<string, SceneNode>()
  const added = new Set<string>()
  const stop = graph.observeNodeChanges({
    before(node) {
      const { id } = node
      if (added.has(id) || before.has(id)) return
      // Edits replace what a field holds, but for long lists of layers, which they add to.
      before.set(id, { ...node, childIds: [...node.childIds] })
    },
    created({ id }) {
      if (!before.has(id)) added.add(id)
    }
  })

  /**
   * What was done so far. `packed` holds the layers that were read already packed, and that this
   * document therefore lacks, when the one the delta is for packs its layers.
   */
  function delta(packed?: readonly PackedLayers[]): FigPopulationDelta {
    const created = [...added].flatMap((id) => graph.getNode(id) ?? [])
    const kept = [...before].flatMap(([id, node]) => {
      const now = graph.getNode(id)
      return now ? [[id, changedFields(node, now)] as const] : []
    })
    const codec = new LayerCodec()
    return {
      created: packed ? [] : created.map((node) => codec.write(node)),
      // The layers of this document may hold the ones read packed, so they go first.
      packed: packed && [...(created.length > 0 ? [packLayers(created)] : []), ...packed],
      updated: kept
        .filter(([, fields]) => Object.keys(fields).length > 0)
        .map(([id, fields]) => [id, fields]),
      deleted: [...before.keys()].filter((id) => !graph.hasNode(id)),
      instanceIndex: graph.instanceIndex
    }
  }

  return { delta, stop }
}

/** Does to a document what loading a page did to the one of the reading thread. */
export function applyFigPopulationDelta(graph: SceneGraph, delta: FigPopulationDelta): void {
  const { created, packed, updated, deleted, instanceIndex } = delta
  const codec = new LayerCodec()
  graph.applyImportedStateDuring(() => {
    packed?.forEach((layers) => graph.loadPackedNodes(layers))
    for (const sent of created) {
      const node = codec.read(sent)
      graph.createNodeWithId(node.id, node.type, node.parentId, node)
    }
    for (const [id, fields] of updated) graph.updateNode(id, fields)
    for (const id of deleted) graph.deleteNode(id)
  })
  if (!packed) return graph.indexInstances()
  // Finding the instances would unpack every one of them, so the other thread's index is taken.
  graph.instanceIndex = new Map([...instanceIndex].map(([id, copies]) => [id, new Set(copies)]))
}

/** What to hand over rather than copy when a delta is posted. */
export const figPopulationDeltaTransferList = ({ packed = [] }: FigPopulationDelta) =>
  packed.map(({ batch }): Transferable => batch.layers.buffer)
