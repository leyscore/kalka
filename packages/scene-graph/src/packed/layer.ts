import { GRAPH_NUMBER_FIELDS, type GraphStore, type GraphValue } from '@kalka/engine'

import type { InstanceOverrideState } from '../instance-overrides'
import { createDefaultNode } from '../node-defaults'
import type { NodeType, SceneNode } from '../types'

/** Names the fields a layer lacks altogether, as opposed to holding `undefined`. */
const ABSENT = '\0absent'

/** Fields `packLayer` writes in a way of their own. */
const HANDLED_FIELDS: ReadonlySet<string> = new Set([
  'id',
  'type',
  'name',
  'instanceOverrides',
  ...GRAPH_NUMBER_FIELDS
])

/** What a new layer of a type holds; read only, as every layer of the type is compared to it. */
interface TypeDefaults {
  values: Readonly<Record<string, unknown>>
  /** The number of fields. */
  size: number
  /** The fields `layerFields` compares, each with its value: all but `HANDLED_FIELDS`. */
  compared: ReadonlyArray<readonly [field: string, value: unknown]>
}

const defaults = new Map<NodeType, TypeDefaults>()

function defaultsOf(type: NodeType): TypeDefaults {
  let known = defaults.get(type)
  if (!known) {
    const values = { ...createDefaultNode(() => '', type) }
    const entries = Object.entries(values)
    const compared = entries.filter(([field]) => !HANDLED_FIELDS.has(field))
    known = { values, size: entries.length, compared }
    defaults.set(type, known)
  }
  return known
}

/** The fields a layer of `type` leaves out of a store where it has the same. */
export function usualFields(type: NodeType): Record<string, GraphValue> {
  // `layerFields` packs these very values where a layer of another type sets them.
  return Object.fromEntries(defaultsOf(type).compared) as Record<string, GraphValue>
}

/** The fields a layer can be found by: all but those packed layers keep in a way of their own. */
export type SearchField = Exclude<
  keyof SceneNode,
  'id' | 'type' | 'name' | 'instanceOverrides' | (typeof GRAPH_NUMBER_FIELDS)[number]
>

/** Whether one of `fields` differs from what a new layer of the node's type has there. */
export function setsField(node: SceneNode, fields: readonly SearchField[]): boolean {
  const { values } = defaultsOf(node.type)
  return fields.some((field) => field in node && !equal(node[field], values[field]))
}

/** Whether `text` is `value` or one of the values in it, at any depth. */
export function holdsText(value: unknown, text: string): boolean {
  if (value === text) return true
  if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) return false
  return Object.values(value).some((item) => holdsText(item, text))
}

/** Whether two field values are equal, for the small plain values defaults are made of. */
function equal(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => equal(item, right[index]))
  }
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => key in right && equal(Reflect.get(left, key), Reflect.get(right, key)))
  )
}

/**
 * What a store keeps of `node`: its fields but those a new layer of the type has the same, and
 * but `overridesToKeep`. Undefined for a layer that has to stay an object. A field may still
 * hold something the store refuses when it is written.
 */
export function layerFields(node: SceneNode): Record<string, GraphValue> | undefined {
  // Renderers tell a stale text picture by its very bytes, so its layer keeps its object.
  if (node.textPicture) return undefined
  const { values: base, size, compared } = defaultsOf(node.type)
  if (typeof node.name !== 'string') return undefined
  // Written even where it is the type's own, so that layers can be found by name.
  const fields: Record<string, GraphValue> = { type: node.type, name: node.name }
  for (const field of GRAPH_NUMBER_FIELDS) {
    if (typeof node[field] !== 'number') return undefined
    fields[field] = node[field]
  }
  const absent: string[] = []
  for (const [field, usual] of compared) {
    const value: unknown = Reflect.get(node, field)
    if (value === undefined && !(field in node)) absent.push(field)
    // The store checks what it is given and throws on what it cannot keep.
    else if (value !== usual && !equal(value, usual)) fields[field] = value as GraphValue
  }
  const present = Object.keys(node)
  if (present.length > size - absent.length)
    for (const field of present)
      if (!(field in base)) fields[field] = Reflect.get(node, field) as GraphValue
  if (absent.length > 0) fields[ABSENT] = absent
  return fields
}

/**
 * Writes `node` into the store and returns its slot, or undefined when a field holds something
 * the store cannot give back as it was.
 */
export function packLayer(store: GraphStore, id: string, node: SceneNode): number | undefined {
  const fields = layerFields(node)
  if (!fields) return undefined
  let slot: number | undefined
  try {
    slot = store.create(id)
    store.setFields(slot, fields)
    return slot
  } catch {
    if (slot !== undefined) store.delete(slot)
    return undefined
  }
}

/**
 * The overrides of a layer that `layerFields` leaves out, for the caller to keep and hand back to
 * `unpackLayer`: they are maps the editor changes in place, on an instance even when empty.
 */
export function overridesToKeep(node: SceneNode): InstanceOverrideState | undefined {
  const { self, descendants } = node.instanceOverrides
  const kept = node.type === 'INSTANCE' || self.size > 0 || descendants.size > 0
  return kept ? node.instanceOverrides : undefined
}

/** The layer a slot holds, as a new object equal to the one packed. */
export function unpackLayer(
  store: GraphStore,
  id: string,
  slot: number,
  overrides?: InstanceOverrideState
): SceneNode {
  const { [ABSENT]: absent, type, ...own } = store.ownFields(slot)
  const node = createDefaultNode(() => id, type as NodeType, own)
  for (const field of GRAPH_NUMBER_FIELDS) node[field] = store.number(slot, field)
  if (overrides) node.instanceOverrides = overrides
  if (Array.isArray(absent))
    for (const field of absent) if (typeof field === 'string') Reflect.deleteProperty(node, field)
  return node
}

/** Some fields of a layer, to read only: they may be the layer's own or shared with others. */
export type NodeFields<Field extends keyof SceneNode> = Readonly<Pick<SceneNode, 'id' | Field>>

/** The fields `readNodeFields` can read: instance overrides are not kept in the store. */
export type ReadableField = Exclude<keyof SceneNode, 'instanceOverrides'>

/** `fields` of the layers in `slots`, whose ids are `ids`, without making the layers' objects. */
export function unpackFields<Field extends ReadableField>(
  store: GraphStore,
  ids: readonly string[],
  slots: readonly number[],
  fields: readonly Field[]
): NodeFields<Field>[] {
  const stored = fields.filter((field) => field !== 'id' && field !== 'type')
  return store.readFields(slots, [ABSENT, 'type', ...stored]).map((own, index) => {
    const { [ABSENT]: absent, ...values } = own
    const usual = defaultsOf(values.type as NodeType).values
    const node: Record<string, unknown> = { ...values, id: ids[index] }
    for (const field of stored)
      if (!(field in node) && !(Array.isArray(absent) && absent.includes(field)))
        node[field] = usual[field]
    return node as NodeFields<Field>
  })
}
