import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { ComponentLibraryRevision, SerializedComponentLibraryRevision } from './model'

/**
 * A deep copy of plain data. Layers are mostly small arrays and objects, which this copies
 * several times faster than `structuredClone`; that takes over for anything else.
 */
function copyData<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map(copyData) as T
  // Not `slice`, which copies nothing for a Node buffer; a clone would take the whole file a
  // view is part of.
  if (value instanceof Uint8Array) return new Uint8Array(value) as T
  const prototype: unknown = Object.getPrototypeOf(value)
  // Assigning a stored `__proto__` key below would set the copy's prototype.
  if (prototype !== Object.prototype || Object.hasOwn(value, '__proto__')) {
    return structuredClone(value)
  }
  const copy: Record<string, unknown> = {}
  for (const key of Object.keys(value)) copy[key] = copyData<unknown>(Reflect.get(value, key))
  return copy as T
}

const copyEntries = <T>(entries: Iterable<[string, T]>): Array<[string, T]> =>
  Array.from(entries, ([id, value]) => [id, copyData(value)])

/** A revision as plain data for a catalog to store, sharing nothing with the revision. */
export function serializeLibraryRevision({
  manifest,
  graph
}: ComponentLibraryRevision): SerializedComponentLibraryRevision {
  return {
    manifest: copyData(manifest),
    graph: {
      rootId: graph.rootId,
      documentColorSpace: graph.documentColorSpace,
      activeMode: [...graph.activeMode],
      nodes: copyEntries(graph.nodeEntries()),
      images: copyEntries(graph.images),
      variables: copyEntries(graph.variables),
      variableCollections: copyEntries(graph.variableCollections)
    }
  }
}

/** Revisions published before pages had guides have none on their layers. */
function readLayer(stored: SceneNode): SceneNode {
  const node = copyData(stored)
  if (!Array.isArray(node.guides)) node.guides = []
  return node
}

/** The revision a catalog stored, sharing nothing with what was stored. */
export function deserializeLibraryRevision({
  manifest,
  graph: stored
}: SerializedComponentLibraryRevision): ComponentLibraryRevision {
  const graph = new SceneGraph()
  const nodes = new Map<string, SceneNode>()
  const instances = new Map<string, Set<string>>()
  for (const [id, layer] of stored.nodes) {
    nodes.set(id, readLayer(layer))
    if (!layer.componentId) continue
    const users = instances.get(layer.componentId)
    if (users) users.add(layer.id)
    else instances.set(layer.componentId, new Set([layer.id]))
  }
  graph.replaceNodes(nodes)
  graph.rootId = stored.rootId
  graph.instanceIndex = instances
  graph.documentColorSpace = stored.documentColorSpace
  graph.activeMode = new Map(stored.activeMode)
  graph.images = new Map(copyEntries(stored.images))
  graph.variables = new Map(copyEntries(stored.variables))
  graph.variableCollections = new Map(copyEntries(stored.variableCollections))
  return { manifest: copyData(manifest), graph }
}
