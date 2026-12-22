import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** What two layers must never share: these are changed in place, or are about one layer only. */
const OWN_FIELDS = new Set(['childIds', 'source', 'instanceOverrides'])

const isPlain = (value: object): boolean => {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Whether two values are equal and may be one object. Maps and sets are written in place, so
 * values holding them never are. One walk answers both, as every field of every layer asks.
 */
function mayBeShared(value: unknown, original: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return value === original || (Number.isNaN(value) && Number.isNaN(original))
  }
  if (value instanceof Map || value instanceof Set) return false
  if (value === original && ArrayBuffer.isView(value)) return true
  if (typeof original !== 'object' || original === null) return false
  if (Array.isArray(value)) {
    if (!Array.isArray(original) || value.length !== original.length) return false
    return value.every((item, index) => mayBeShared(item, original[index]))
  }
  if (!isPlain(value) || !isPlain(original)) return isEqual(value, original)
  const keys = Object.keys(value)
  if (keys.length !== Object.keys(original).length) return false
  return keys.every(
    (key) =>
      Object.hasOwn(original, key) &&
      mayBeShared(Reflect.get(value, key), Reflect.get(original, key))
  )
}

/**
 * Saves memory in files with many instances. Where a layer of an instance looks like the one in the
 * component, it points at the very same paints, glyphs and other values. That is safe because an
 * edit puts a new value in the layer and leaves the old one as it was.
 */
export function shareUnchanged(
  graph: SceneGraph,
  node: Readonly<SceneNode>,
  source: Readonly<SceneNode>
): void {
  const shared: Partial<SceneNode> = {}
  for (const field of Object.keys(node)) {
    if (OWN_FIELDS.has(field)) continue
    const value: unknown = Reflect.get(node, field)
    const original: unknown = Reflect.get(source, field)
    if (value === original || value === null || typeof value !== 'object') continue
    if (!mayBeShared(value, original)) continue
    Reflect.set(shared, field, original)
  }
  graph.setNodeFieldsRaw(node.id, shared)
}
