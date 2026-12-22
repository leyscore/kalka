import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/**
 * Fields a layer keeps its own: its children, and state written in place, such as its source
 * metadata and its override maps.
 */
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
 * A layer inside an instance holds what its component's layer holds unless an override changed
 * it. Each equal value is the component layer's own object rather than a copy, so a design kit's
 * many instances do not each repeat their components' paints, glyphs, and defaults. Values are
 * replaced, never written into, once loaded; loading writes only into fields a layer keeps.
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
