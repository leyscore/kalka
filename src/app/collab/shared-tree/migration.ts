import { union } from 'es-toolkit/array'
import * as v from 'valibot'

import { siblingOrderKeys } from '@kalka/scene-graph/order-keys'

import { newestParent } from '@/app/collab/tree/entries'

import {
  claimRoot,
  ensureParentEntries,
  hasParentEntries,
  markTreeFormat,
  readOrderKey,
  readParentEntries,
  readRoot,
  writeOrderKey,
  writePage,
  writeParentEntry,
  type SharedDocument,
  type YLayer,
  type YNodes
} from './fields'

/** What format 1 stored about the tree, where later formats derive it. */
const PARENT_FIELD = 'parentId'
const CHILDREN_FIELD = 'childIds'
const parentSchema = v.nullable(v.string())
const childrenSchema = v.fallback(v.array(v.string()), [])

export function isLegacyLayer(layer: YLayer): boolean {
  return layer.has(PARENT_FIELD) && !hasParentEntries(layer)
}

/** A layer's format 1 parent: null for a root, undefined when it is not readable. */
function legacyParentOf(layer: YLayer | undefined): string | null | undefined {
  const parentId = layer?.get(PARENT_FIELD)
  return v.is(parentSchema, parentId) ? parentId : undefined
}

function legacyChildrenOf(layer: YLayer | undefined): string[] {
  return v.parse(childrenSchema, layer?.get(CHILDREN_FIELD))
}

/**
 * Converts the layers format 1 stored among `layerIds`. A layer's parent becomes its only entry,
 * with counter 0; its place in the parent's `childIds` becomes an order key, which leaves the
 * siblings converted before where they are; and the page above it is recorded. Everything written
 * follows from the document alone, so peers converting at the same time write the same thing.
 */
export function migrateLegacyLayers(document: SharedDocument, layerIds: Iterable<string>): void {
  const { ydoc, nodes, meta } = document
  const legacy = new Map<string, YLayer>()
  for (const id of layerIds) {
    const layer = nodes.get(id)
    if (layer && isLegacyLayer(layer)) legacy.set(id, layer)
  }
  if (legacy.size === 0) return

  const families = new Map<string | null, string[]>()
  for (const [id, layer] of legacy) {
    const parentId = legacyParentOf(layer)
    if (parentId === undefined) continue
    const family = families.get(parentId)
    if (family) family.push(id)
    else families.set(parentId, [id])
  }
  // Found now, while every layer still has its format 1 parent to follow.
  const pages = new Map(Array.from(legacy.keys(), (id) => [id, legacyPageOf(nodes, id)]))

  ydoc.transact(() => {
    for (const [parentId, family] of families) {
      if (parentId === null) convertRoots(document, family)
      else convertChildren(nodes, parentId, new Set(family), pages)
    }
    for (const layer of legacy.values()) {
      // A layer whose parent was not readable keeps its old fields, and stays out of the tree.
      if (!hasParentEntries(layer)) continue
      layer.delete(PARENT_FIELD)
      layer.delete(CHILDREN_FIELD)
    }
    markTreeFormat(meta)
  })
}

/**
 * Marks the parentless layers as roots, and claims the room's. A format 1 room could have several,
 * such as the document a joiner had open: the one with the most children is the room's, and the
 * lowest id among those with as many.
 */
function convertRoots({ nodes, meta }: SharedDocument, rootIds: readonly string[]): void {
  for (const id of rootIds) {
    const layer = nodes.get(id)
    if (layer) ensureParentEntries(layer)
  }
  if (readRoot(meta) !== undefined) return
  let room: { id: string; children: number } | undefined
  for (const id of rootIds.toSorted()) {
    const children = legacyChildrenOf(nodes.get(id)).length
    if (!room || children > room.children) room = { id, children }
  }
  if (room) claimRoot(meta, room.id)
}

/** Converts one parent's children, in the order it lists them, then those it does not list. */
function convertChildren(
  nodes: YNodes,
  parentId: string,
  converting: ReadonlySet<string>,
  pages: ReadonlyMap<string, string | undefined>
): void {
  const isChild = (id: string) => {
    const layer = nodes.get(id)
    return layer && (converting.has(id) || readParentEntries(layer)?.has(parentId))
  }
  const listed = legacyChildrenOf(nodes.get(parentId)).filter(isChild)
  const order = union(listed, [...converting].sort())
  const orderKeys = siblingOrderKeys(
    order.map((id) => {
      const layer = nodes.get(id)
      return layer && !converting.has(id) ? readOrderKey(layer) : undefined
    })
  )
  for (const [index, id] of order.entries()) {
    const layer = nodes.get(id)
    if (!layer || !converting.has(id)) continue
    writeParentEntry(layer, parentId, 0)
    writeOrderKey(layer, orderKeys[index])
    const pageId = pages.get(id)
    if (pageId !== undefined) writePage(layer, pageId)
  }
}

/** The page above a layer, through parents of either format; undefined for roots and pages. */
function legacyPageOf(nodes: YNodes, layerId: string): string | undefined {
  const isPage = (layer: YLayer | undefined) => layer?.get('type') === 'CANVAS'
  let layer = nodes.get(layerId)
  if (isPage(layer)) return undefined
  // Format 1 could hold a loop, so the walk also stops after as many steps as there are layers.
  for (let steps = nodes.size; layer && steps > 0; steps--) {
    const entries = readParentEntries(layer)
    const parentId = entries ? newestParent(entries) : legacyParentOf(layer)
    if (!parentId) return undefined
    layer = nodes.get(parentId)
    if (isPage(layer)) return parentId
  }
  return undefined
}
