import { isEqual } from 'es-toolkit/predicate'

import { type PackedLayers, packLayers, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import {
  createNodeDeserializer,
  createNodeSerializer,
  type SerializedNode
} from '#core/kiwi/fig/parse/transfer'

export interface FigPopulationDelta {
  /**
   * Layers the load created, as the reader's worker sends a graph: only the fields that differ
   * from a new layer's. They still share their lists and records with the worker's graph, which
   * posting the delta copies.
   */
  created: SerializedNode[]
  /** The layers of `created` instead, when they go straight into the engine's memory. */
  packed?: PackedLayers[]
  updated: Array<[string, Partial<SceneNode>]>
  deleted: string[]
  instanceIndex: Array<[string, string[]]>
  populatedRootIds: string[]
}

export interface FigMutationJournal {
  before: Map<string, Partial<SceneNode>>
  created: Set<string>
  deleted: Set<string>
  stop: () => void
}

export function installFigMutationJournal(graph: SceneGraph): FigMutationJournal {
  const existingAtStart = new Set(graph.nodeIds())
  const before = new Map<string, Partial<SceneNode>>()
  const created = new Set<string>()
  const deleted = new Set<string>()
  const original = {
    createNode: graph.createNode.bind(graph),
    createNodeWithId: graph.createNodeWithId.bind(graph),
    updateNode: graph.updateNode.bind(graph),
    deleteNode: graph.deleteNode.bind(graph)
  }
  function touch(id: string | null | undefined, fields: Iterable<keyof SceneNode>): void {
    if (!id || created.has(id)) return
    const node = graph.getNode(id)
    if (!node) return
    const snapshot = before.get(id) ?? {}
    before.set(id, snapshot)
    for (const field of fields) {
      if (!(field in snapshot)) Object.assign(snapshot, { [field]: structuredClone(node[field]) })
    }
  }
  graph.createNode = ((type, parentId, overrides) => {
    touch(parentId, ['childIds'])
    const node = original.createNode(type, parentId, overrides)
    created.add(node.id)
    return node
  }) as SceneGraph['createNode']
  graph.createNodeWithId = ((id, type, parentId, overrides) => {
    touch(parentId, ['childIds'])
    const node = original.createNodeWithId(id, type, parentId, overrides)
    created.add(node.id)
    return node
  }) as SceneGraph['createNodeWithId']
  graph.updateNode = ((id, changes) => {
    const node = created.has(id) ? undefined : graph.getNode(id)
    if (node) {
      const fields = (Object.keys(changes) as (keyof SceneNode)[]).filter(
        (field) => !isEqual(node[field], changes[field])
      )
      if (fields.length > 0) fields.push('source')
      if ('componentId' in changes) fields.push('componentId')
      if ('fills' in changes || 'strokes' in changes) fields.push('boundVariables')
      touch(id, fields)
    }
    original.updateNode(id, changes)
  }) as SceneGraph['updateNode']
  graph.deleteNode = ((id) => {
    const node = graph.getNode(id)
    touch(node?.parentId, ['childIds'])
    const pending = node ? [id] : []
    while (pending.length > 0) {
      const currentId = pending.pop()
      if (!currentId) continue
      const current = graph.getNode(currentId)
      if (current) pending.push(...current.childIds)
      if (!existingAtStart.has(currentId)) {
        created.delete(currentId)
        before.delete(currentId)
      } else deleted.add(currentId)
    }
    original.deleteNode(id)
  }) as SceneGraph['deleteNode']
  return {
    before,
    created,
    deleted,
    stop() {
      graph.createNode = original.createNode
      graph.createNodeWithId = original.createNodeWithId
      graph.updateNode = original.updateNode
      graph.deleteNode = original.deleteNode
    }
  }
}

export function buildFigPopulationDelta(
  graph: SceneGraph,
  journal: FigMutationJournal,
  populatedRootIds: Iterable<string>,
  /**
   * The layers read packed already, when the graph the delta is for packs its nodes; the graph
   * does not have them.
   */
  packed?: readonly PackedLayers[]
): FigPopulationDelta {
  const updated: Array<[string, Partial<SceneNode>]> = []
  for (const [id, previous] of journal.before) {
    const current = graph.getNode(id)
    if (!current || journal.deleted.has(id)) continue
    const changes: Partial<SceneNode> = {}
    for (const key of Object.keys(previous) as (keyof SceneNode)[]) {
      if (!isEqual(previous[key], current[key]))
        Object.assign(changes, { [key]: structuredClone(current[key]) })
    }
    if (Object.keys(changes).length > 0) updated.push([id, changes])
  }
  const created = [...journal.created].flatMap((id) => graph.getNode(id) ?? [])
  return {
    created: packed ? [] : created.map(createNodeSerializer()),
    // Ones made here may hold the others, so they come first.
    packed: packed && (created.length > 0 ? [packLayers(created), ...packed] : [...packed]),
    updated,
    deleted: [...journal.deleted],
    instanceIndex: [...graph.instanceIndex].map(([id, ids]) => [id, [...ids]]),
    populatedRootIds: [...populatedRootIds]
  }
}

export function applyFigPopulationDelta(graph: SceneGraph, delta: FigPopulationDelta): void {
  const read = createNodeDeserializer()
  const { packed } = delta
  graph.applyImportedStateDuring(() => {
    for (const layers of packed ?? []) graph.loadPackedNodes(layers)
    for (const entry of delta.created) {
      const node = read(entry)
      graph.createNodeWithId(node.id, node.type, node.parentId, node)
    }
    for (const [id, changes] of delta.updated) graph.updateNode(id, changes)
    for (const id of delta.deleted) graph.deleteNode(id)
  })
  // Indexing reads every instance, which would make the objects packing just saved.
  if (packed)
    graph.instanceIndex = new Map(delta.instanceIndex.map(([id, ids]) => [id, new Set(ids)]))
  else graph.indexInstances()
}

/** The buffers of a delta to transfer rather than copy. */
export function figPopulationDeltaTransferList(delta: FigPopulationDelta): Transferable[] {
  return (delta.packed ?? []).map(({ batch }) => batch.layers.buffer)
}
