import type { SceneNode } from './types'

/** A layer's field, or something finer in it, such as `boundVariables/fills/0/color`. */
export type InstanceOverrideField = string

type OverrideFields = Map<InstanceOverrideField, unknown>

/**
 * What an instance changes from its component: on itself, and on the layers in it by their ids. A
 * value of undefined counts as a change, so ask `hasInstanceOverride` whether there is one.
 */
export interface InstanceOverrideState {
  self: OverrideFields
  descendants: Map<string, OverrideFields>
}

export function createInstanceOverrideState(): InstanceOverrideState {
  return { self: new Map(), descendants: new Map() }
}

function fieldsOf(
  { self, descendants }: InstanceOverrideState,
  instanceId: string,
  nodeId: string
): OverrideFields | undefined {
  return nodeId === instanceId ? self : descendants.get(nodeId)
}

export function getInstanceOverride(
  state: InstanceOverrideState,
  instanceId: string,
  nodeId: string,
  field: InstanceOverrideField
): unknown {
  return fieldsOf(state, instanceId, nodeId)?.get(field)
}

export function hasInstanceOverride(
  state: InstanceOverrideState,
  instanceId: string,
  nodeId: string,
  field: InstanceOverrideField
): boolean {
  return fieldsOf(state, instanceId, nodeId)?.has(field) ?? false
}

/** Records a change, or just that there is one for a field whose value the layer itself has. */
export function setInstanceOverride(
  state: InstanceOverrideState,
  instanceId: string,
  nodeId: string,
  field: InstanceOverrideField,
  value: unknown = true
): void {
  let fields = fieldsOf(state, instanceId, nodeId)
  if (!fields) {
    fields = new Map()
    state.descendants.set(nodeId, fields)
  }
  fields.set(field, value)
}

/** Forgets a change, and the layer with its last one. Returns whether there was one. */
export function deleteInstanceOverride(
  state: InstanceOverrideState,
  instanceId: string,
  nodeId: string,
  field: InstanceOverrideField
): boolean {
  const fields = fieldsOf(state, instanceId, nodeId)
  const isDeleted = fields?.delete(field) ?? false
  if (isDeleted && fields !== state.self && fields?.size === 0) state.descendants.delete(nodeId)
  return isDeleted
}

export function clearInstanceOverrides({ self, descendants }: InstanceOverrideState): void {
  self.clear()
  descendants.clear()
}

/** Goes through the changes, the instance's own first, with an empty id for it. */
export function forEachInstanceOverride(
  { self, descendants }: InstanceOverrideState,
  callback: (nodeId: string, field: InstanceOverrideField, value: unknown) => void
): void {
  for (const [nodeId, fields] of [['', self] as const, ...descendants])
    for (const [field, value] of fields) callback(nodeId, field, value)
}

/**
 * The component's layer that a layer of `instance` copies. It is the layer's `componentId`, unless
 * the layer was swapped: then that is its new component, and the instance noted what it copied.
 */
export function sourceLayerId(instance: SceneNode, { id, componentId }: SceneNode): string | null {
  const noted = getInstanceOverride(
    instance.instanceOverrides,
    instance.id,
    id,
    'sourceComponentId'
  )
  return typeof noted === 'string' ? noted : componentId
}

/** The state with other values, and other ids for the layers. No two of them can become one. */
function mapOverrides(
  { self, descendants }: InstanceOverrideState,
  mapValue: (value: unknown, field: InstanceOverrideField) => unknown,
  mapId: (id: string) => string
): InstanceOverrideState {
  const mapFields = (fields: OverrideFields): OverrideFields => {
    const mapped: OverrideFields = new Map()
    for (const [field, value] of fields) mapped.set(field, mapValue(value, field))
    return mapped
  }
  const mapped: InstanceOverrideState = { self: mapFields(self), descendants: new Map() }
  for (const [id, fields] of descendants) {
    const newId = mapId(id)
    if (mapped.descendants.has(newId))
      throw new Error(`Duplicate remapped override target ${newId}`)
    mapped.descendants.set(newId, mapFields(fields))
  }
  return mapped
}

export function cloneInstanceOverrideState(state: InstanceOverrideState): InstanceOverrideState {
  return mapOverrides(
    state,
    (value) => structuredClone(value),
    (id) => id
  )
}

/** Gives the ids that things in one document have in another. */
export interface InstanceOverrideReferenceMapper {
  node: (id: string) => string
  variable: (id: string) => string
}

/**
 * The changes as another document would hold them. Only the fields that hold an id are looked up:
 * a text can look like one, and what comes from the `.fig` format has ids of its own.
 */
export function remapInstanceOverrideState(
  state: InstanceOverrideState,
  references: InstanceOverrideReferenceMapper
): InstanceOverrideState {
  const mapValue = (value: unknown, field: InstanceOverrideField) => {
    if (typeof value !== 'string') return structuredClone(value)
    if (field.startsWith('boundVariables/')) return references.variable(value)
    const isLayer = field === 'componentId' || field === 'sourceComponentId'
    return isLayer ? references.node(value) : value
  }
  return mapOverrides(state, mapValue, references.node)
}

/** A value for JSON, which has no undefined. */
export interface SerializedOverrideValue {
  defined: boolean
  value?: unknown
}

type SerializedFields = Array<[InstanceOverrideField, SerializedOverrideValue]>

export interface SerializedInstanceOverrideState {
  self: SerializedFields
  descendants: Array<[string, SerializedFields]>
}

export function serializeInstanceOverrideState({
  self,
  descendants
}: InstanceOverrideState): SerializedInstanceOverrideState {
  const serialize = (fields: OverrideFields): SerializedFields =>
    Array.from(fields, ([field, value]) => [
      field,
      value === undefined ? { defined: false } : { defined: true, value }
    ])
  return {
    self: serialize(self),
    descendants: Array.from(descendants, ([id, fields]) => [id, serialize(fields)])
  }
}

/** The entries of a stored map, without what can't be one. */
function* storedEntries(stored: unknown): Generator<[key: string, value: unknown]> {
  if (!Array.isArray(stored)) return
  for (const entry of stored as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2) continue
    const [key, value] = entry as unknown[]
    if (typeof key === 'string') yield [key, value]
  }
}

function deserializeFields(stored: unknown): OverrideFields {
  const fields: OverrideFields = new Map()
  for (const [field, value] of storedEntries(stored)) {
    if (typeof value !== 'object' || value === null || !('defined' in value)) continue
    if (value.defined === false) fields.set(field, undefined)
    else if (value.defined === true && 'value' in value) fields.set(field, value.value)
  }
  return fields
}

/** Reads what `serializeInstanceOverrideState` wrote, and leaves out what it can't have. */
export function deserializeInstanceOverrideState(stored: unknown): InstanceOverrideState {
  const state = createInstanceOverrideState()
  if (typeof stored !== 'object' || stored === null) return state
  if ('self' in stored) state.self = deserializeFields(stored.self)
  if ('descendants' in stored) {
    for (const [id, fields] of storedEntries(stored.descendants))
      state.descendants.set(id, deserializeFields(fields))
  }
  return state
}
