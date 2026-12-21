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
  fields: readonly string[]
}

const defaults = new Map<NodeType, TypeDefaults>()

function defaultsOf(type: NodeType): TypeDefaults {
  let known = defaults.get(type)
  if (!known) {
    const values = { ...createDefaultNode(() => '', type) }
    known = { values, fields: Object.keys(values) }
    defaults.set(type, known)
  }
  return known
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
 * Writes `node` into the store and returns its slot, or undefined when a field holds something
 * the store cannot give back as it was. `overridesToKeep` are not written. Fields as a new layer of the type has them are left out.
 */
export function packLayer(store: GraphStore, id: string, node: SceneNode): number | undefined {
  // Renderers tell a stale text picture by its very bytes, so its layer keeps its object.
  if (node.textPicture) return undefined
  const { values: base, fields: known } = defaultsOf(node.type)
  if (typeof node.name !== 'string') return undefined
  // Written even where it is the type's own, so that layers can be found by name.
  const fields: Record<string, GraphValue> = { type: node.type, name: node.name }
  for (const field of GRAPH_NUMBER_FIELDS) {
    if (typeof node[field] !== 'number') return undefined
    fields[field] = node[field]
  }
  const absent: string[] = []
  for (const field of known) {
    if (HANDLED_FIELDS.has(field)) continue
    const value: unknown = Reflect.get(node, field)
    if (value === undefined && !(field in node)) absent.push(field)
    // The store checks what it is given and throws on what it cannot keep.
    else if (value !== base[field] && !equal(value, base[field]))
      fields[field] = value as GraphValue
  }
  const present = Object.keys(node)
  if (present.length > known.length - absent.length)
    for (const field of present)
      if (!(field in base)) fields[field] = Reflect.get(node, field) as GraphValue
  if (absent.length > 0) fields[ABSENT] = absent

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
 * The overrides of a layer that `packLayer` leaves out, for the caller to keep and hand back to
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
