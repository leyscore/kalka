import * as v from 'valibot'
import * as Y from 'yjs'

import { randomIndex } from '@kalka/scene-graph/random'

/**
 * What a shared document stores about the layer tree. A layer's map has three fields for it:
 *
 * - `parents`: a nested map from each parent the layer was ever put under to a move counter;
 * - `orderKey`: its fractional position among its siblings;
 * - `page`: the page it was last put on, where it goes once none of its parents is left.
 *
 * `parentId` and `childIds` are never stored: each peer derives them (`../tree/layer-tree.ts`).
 * The document's `meta` map has the room's root and name, the move clock, and this format, whose
 * version 4 added variables and collections. A version 3 room converts by itself: it shares them
 * as soon as a version 4 peer writes them.
 */
export const TREE_FORMAT = 4
export const PARENTS_FIELD = 'parents'
export const ORDER_KEY_FIELD = 'orderKey'
export const PAGE_FIELD = 'page'

const META = { root: 'root', name: 'name', clock: 'clock', format: 'treeFormat' } as const

/** One layer's shared fields. */
export type YLayer = Y.Map<unknown>
export type YNodes = Y.Map<YLayer>
export type YMeta = Y.Map<unknown>

/** The document a room shares, and the maps Kalka keeps layers, images and settings in. */
export interface SharedDocument {
  readonly ydoc: Y.Doc
  readonly nodes: YNodes
  readonly images: Y.Map<Uint8Array>
  readonly meta: YMeta
}

export function openSharedDocument(ydoc: Y.Doc): SharedDocument {
  return {
    ydoc,
    nodes: ydoc.getMap('nodes'),
    images: ydoc.getMap('images'),
    meta: ydoc.getMap('meta')
  }
}

const counterSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
const layerIdSchema = v.pipe(v.string(), v.nonEmpty())
const orderKeySchema = v.pipe(v.string(), v.regex(/^[ -~]{1,4096}$/))
const roomNameSchema = v.pipe(v.string(), v.nonEmpty(), v.maxLength(256))

/** A value a peer wrote, or undefined when it is not what the field holds. */
function accepted<T>(schema: v.GenericSchema<T>, value: unknown): T | undefined {
  return v.is(schema, value) ? value : undefined
}

/** Yjs records a write even when it changes nothing, so equal values are not written again. */
function assign(target: Y.Map<unknown>, field: string, value: string | number): void {
  if (target.get(field) !== value) target.set(field, value)
}

/** The nested map of a layer's parents; undefined for a layer of the first format. */
function parentsOf(layer: YLayer): Y.Map<unknown> | undefined {
  const parents = layer.get(PARENTS_FIELD)
  return parents instanceof Y.Map ? parents : undefined
}

export function hasParentEntries(layer: YLayer): boolean {
  return parentsOf(layer) !== undefined
}

/**
 * Parents are stored as a map from parent id to counter, so that two people moving a layer at once
 * still agree. Undefined for layers written before that map existed.
 */
export function readParentEntries(layer: YLayer): Map<string, number> | undefined {
  const parents = parentsOf(layer)
  if (!parents) return undefined
  const entries = new Map<string, number>()
  parents.forEach((value, parentId) => {
    const counter = accepted(counterSchema, value)
    if (counter !== undefined) entries.set(parentId, counter)
  })
  return entries
}

export function writeParentEntry(layer: YLayer, parentId: string, counter: number): void {
  assign(ensureParentEntries(layer), parentId, counter)
}

/** Gives a layer its parents map. The root's stays empty, which is what makes it the root. */
export function ensureParentEntries(layer: YLayer): Y.Map<unknown> {
  const existing = parentsOf(layer)
  if (existing) return existing
  const parents = new Y.Map<unknown>()
  layer.set(PARENTS_FIELD, parents)
  return parents
}

export function readOrderKey(layer: YLayer): string | undefined {
  return accepted(orderKeySchema, layer.get(ORDER_KEY_FIELD))
}

export function writeOrderKey(layer: YLayer, orderKey: string): void {
  assign(layer, ORDER_KEY_FIELD, orderKey)
}

export function readPage(layer: YLayer): string | undefined {
  return accepted(layerIdSchema, layer.get(PAGE_FIELD))
}

export function writePage(layer: YLayer, pageId: string): void {
  assign(layer, PAGE_FIELD, pageId)
}

/**
 * The root of the document the room shares. Only Share and the conversion of a saved room write
 * it: a new room has one sharer, and converting peers all pick the same root, so two values never
 * compete. Someone who joins never writes their own document into the room.
 */
export function readRoot(meta: YMeta): string | undefined {
  return accepted(layerIdSchema, meta.get(META.root))
}

export function claimRoot(meta: YMeta, rootId: string): void {
  if (readRoot(meta) === undefined) meta.set(META.root, rootId)
}

/** What the shared document is called, for the tabs of everyone in the room. */
export function readRoomName(meta: YMeta): string | undefined {
  return accepted(roomNameSchema, meta.get(META.name))
}

export function writeRoomName(meta: YMeta, name: string): void {
  if (name !== '') assign(meta, META.name, name)
}

/** The highest counter any peer gave a move, as far as the document knows. */
export function readClock(meta: YMeta): number {
  return accepted(counterSchema, meta.get(META.clock)) ?? 0
}

export function writeClock(meta: YMeta, counter: number): void {
  meta.set(META.clock, counter)
}

export function markTreeFormat(meta: YMeta): void {
  assign(meta, META.format, TREE_FORMAT)
}

/** Three random characters from `!` to `~`, so keys inserted at the same spot at once differ. */
export function randomKeySuffix(): string {
  return String.fromCharCode(...Array.from({ length: 3 }, () => 33 + randomIndex(94)))
}
