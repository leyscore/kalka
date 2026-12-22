import { partition } from 'es-toolkit/array'

import type { SceneGraph, Variable, VariableCollection } from '../'
import { differingKeys } from './compare'
import type { LayerChangeKind } from './layers'
import { placeAfterNearest } from './order'

/**
 * What changed between two states of a document's variables, as Figma's branch review lists
 * them next to layers: the collections and variables added, removed or changed, matched by ID.
 * A variable added or removed with its collection counts in the collection's change.
 */

export type VariableEntity = 'collection' | 'variable'

export interface VariableChange {
  id: string
  entity: VariableEntity
  kind: LayerChangeKind
  name: string
  /** The collection a variable belongs to, by name; a collection's own name for a collection. */
  collection: string
  /** The fields that differ on a changed one; empty for one added or removed. */
  fields: string[]
  /** Variables added or removed with an added or removed collection. */
  descendants: number
}

/** Fields not compared: the ID, and a collection's variable list, which its variables follow. */
const IDENTITY_AND_MEMBERS = new Set(['id', 'variableIds'])

interface EntryChange<Entry> {
  entry: Entry
  kind: LayerChangeKind
  fields: string[]
}

/** The entries added or changed, in the later state's order, then the removed ones. */
function diffEntries<Entry extends object>(
  before: ReadonlyMap<string, Entry>,
  after: ReadonlyMap<string, Entry>
): EntryChange<Entry>[] {
  const changes: EntryChange<Entry>[] = []
  for (const [id, entry] of after) {
    const earlier = before.get(id)
    const fields = earlier ? differingKeys(earlier, entry, IDENTITY_AND_MEMBERS) : []
    if (!earlier) changes.push({ entry, kind: 'added', fields })
    else if (fields.length > 0) changes.push({ entry, kind: 'changed', fields })
  }
  for (const [id, entry] of before)
    if (!after.has(id)) changes.push({ entry, kind: 'removed', fields: [] })
  return changes
}

/** The collections, then the variables, that differ between `before` and `after`. */
export function diffVariables(before: SceneGraph, after: SceneGraph): VariableChange[] {
  const collections = diffEntries(before.variableCollections, after.variableCollections).map(
    ({ entry: { id, name, variableIds }, kind, fields }): VariableChange => {
      const descendants = kind === 'changed' ? 0 : variableIds.length
      return { id, entity: 'collection', kind, name, collection: name, fields, descendants }
    }
  )
  const variables = diffEntries(before.variables, after.variables).flatMap(
    ({ entry: { id, name, collectionId }, kind, fields }): VariableChange[] => {
      // One added or removed with its collection is counted in that collection's change.
      const elsewhere = kind === 'added' ? before : after
      if (kind !== 'changed' && !elsewhere.variableCollections.has(collectionId)) return []
      const holder = (kind === 'removed' ? before : after).variableCollections.get(collectionId)
      const collection = holder?.name ?? ''
      return [{ id, entity: 'variable', kind, name, collection, fields, descendants: 0 }]
    }
  )
  return [...collections, ...variables]
}

function addCollectionWithVariables(
  target: SceneGraph,
  from: SceneGraph,
  collection: VariableCollection
): void {
  target.addCollection({ ...structuredClone(collection), variableIds: [] })
  for (const id of collection.variableIds) {
    const variable = from.variables.get(id)
    if (variable && !target.variables.has(id)) target.addVariable(structuredClone(variable))
  }
}

function takeCollection(target: SceneGraph, from: SceneGraph, change: VariableChange): boolean {
  const { id, kind, fields } = change
  if (kind === 'removed') {
    target.removeCollection(id)
    return true
  }
  const wanted = from.variableCollections.get(id)
  const current = target.variableCollections.get(id)
  if (!wanted || Boolean(current) === (kind === 'added')) return false
  if (!current) {
    addCollectionWithVariables(target, from, wanted)
    return true
  }
  for (const field of fields) {
    const value: unknown = Reflect.get(wanted, field)
    if (Object.hasOwn(wanted, field)) Reflect.set(current, field, structuredClone(value))
    else Reflect.deleteProperty(current, field)
  }
  // The mode shown may be one the change took away.
  const shown = target.getActiveModeId(id)
  if (current.modes.every(({ modeId }) => modeId !== shown))
    target.setActiveMode(id, current.defaultModeId)
  return true
}

/** Lists a variable in its collection where `from` has it, and in no other collection. */
function fileVariable(
  target: SceneGraph,
  from: SceneGraph,
  { id, collectionId }: Variable,
  previousCollectionId: string | undefined
): void {
  const without = (holder: VariableCollection) => holder.variableIds.filter((other) => other !== id)
  const previous = target.variableCollections.get(previousCollectionId ?? collectionId)
  if (previous) previous.variableIds = without(previous)
  const holder = target.variableCollections.get(collectionId)
  if (!holder) return
  const others = without(holder)
  const order = from.variableCollections.get(collectionId)?.variableIds ?? []
  holder.variableIds = others.toSpliced(placeAfterNearest(order, id, others), 0, id)
}

function takeVariable(target: SceneGraph, from: SceneGraph, change: VariableChange): boolean {
  if (change.kind === 'removed') {
    target.removeVariable(change.id)
    return true
  }
  const wanted = from.variables.get(change.id)
  const current = target.variables.get(change.id)
  if (!wanted || !target.variableCollections.has(wanted.collectionId)) return false
  if (Boolean(current) === (change.kind === 'added')) return false
  target.variables.set(wanted.id, structuredClone(wanted))
  fileVariable(target, from, wanted, current?.collectionId)
  return true
}

/**
 * Applies the chosen variable changes of `from` to `target`: collections first, so a variable
 * added to a collection added too finds it. Returns the IDs of those it could not place, such as
 * a variable added to a collection the target removed.
 */
export function applyVariableChanges(
  target: SceneGraph,
  from: SceneGraph,
  changes: readonly VariableChange[]
): string[] {
  const [collections, variables] = partition(changes, ({ entity }) => entity === 'collection')
  const unplaced = [
    ...collections.filter((change) => !takeCollection(target, from, change)),
    ...variables.filter((change) => !takeVariable(target, from, change))
  ]
  return unplaced.map(({ id }) => id)
}
