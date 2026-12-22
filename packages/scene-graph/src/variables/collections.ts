import { compact, without } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'

import { BLACK } from '../constants'
import type { SceneGraph } from '../index'
import { siblingOrderKeys } from '../order-keys'
import type {
  Variable,
  VariableCollection,
  VariableCollectionMode,
  VariableType,
  VariableValue
} from '../types'
import { forgetVariable } from './bind'

/** The document's variables, the collections that they are in, and the modes of these. */

const EMPTY_VALUES: Record<VariableType, VariableValue> = {
  COLOR: BLACK,
  FLOAT: 0,
  BOOLEAN: false,
  STRING: ''
}

export function getVariablesForCollection(graph: SceneGraph, collectionId: string): Variable[] {
  const { variableIds = [] } = graph.variableCollections.get(collectionId) ?? {}
  return compact(variableIds.map((id) => graph.variables.get(id)))
}

export function getVariablesByType(graph: SceneGraph, type: VariableType): Variable[] {
  return Array.from(graph.variables.values()).filter((variable) => variable.type === type)
}

export function addVariable(graph: SceneGraph, variable: Variable): void {
  const { id, collectionId } = variable
  graph.variables.set(id, variable)
  const listed = graph.variableCollections.get(collectionId)?.variableIds
  if (listed?.includes(id) === false) listed.push(id)
}

export function createVariable(
  graph: SceneGraph,
  generateId: () => string,
  name: string,
  type: VariableType,
  collectionId: string,
  value: VariableValue = EMPTY_VALUES[type]
): Variable {
  const modes = graph.variableCollections.get(collectionId)?.modes
  if (!modes) throw new Error(`Collection "${collectionId}" not found`)
  const variable: Variable = {
    id: generateId(),
    collectionId,
    name,
    description: '',
    type,
    valuesByMode: Object.fromEntries(modes.map(({ modeId }) => [modeId, structuredClone(value)])),
    hiddenFromPublishing: false
  }
  addVariable(graph, variable)
  return variable
}

/** Deletes a variable. The layers that follow it keep the value that they have. */
export function removeVariable(graph: SceneGraph, id: string): void {
  const variable = graph.variables.get(id)
  if (!variable) return
  graph.variables.delete(id)
  const collection = graph.variableCollections.get(variable.collectionId)
  // A new list, since undo steps and views can hold the old one.
  if (collection) collection.variableIds = without(collection.variableIds, id)
  forgetVariable(graph, id)
}

export function addCollection(graph: SceneGraph, collection: VariableCollection): void {
  graph.variableCollections.set(collection.id, collection)
  if (!graph.activeMode.has(collection.id)) setDefaultActive(graph, collection)
}

export function createCollection(
  graph: SceneGraph,
  generateId: () => string,
  name: string
): VariableCollection {
  const id = generateId()
  const firstMode: VariableCollectionMode = { modeId: generateId(), name: 'Mode 1' }
  const collection: VariableCollection = {
    id,
    name,
    variableIds: [],
    modes: [firstMode],
    defaultModeId: firstMode.modeId
  }
  addCollection(graph, collection)
  return collection
}

/** Deletes a collection with its variables. */
export function removeCollection(graph: SceneGraph, id: string): void {
  // Each variable replaces the list as it goes, so this goes through the first one.
  for (const variableId of graph.variableCollections.get(id)?.variableIds ?? [])
    removeVariable(graph, variableId)
  graph.activeMode.delete(id)
  graph.variableCollections.delete(id)
}

function setDefaultActive(graph: SceneGraph, { id, defaultModeId }: VariableCollection): void {
  setActiveMode(graph, id, defaultModeId)
}

/** Has the editor show a mode, where layers don't ask for another. */
export function setActiveMode(graph: SceneGraph, collectionId: string, modeId: string): void {
  graph.activeMode.set(collectionId, modeId)
}

/** Adds a mode, in which each variable has the value that it has in another, the default one. */
export function addMode(
  graph: SceneGraph,
  collectionId: string,
  modeId: string,
  name: string,
  copiedModeId?: string
): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection) return
  collection.modes.push({ modeId, name })
  const from = copiedModeId ?? collection.defaultModeId
  for (const { valuesByMode } of getVariablesForCollection(graph, collectionId))
    valuesByMode[modeId] = structuredClone(valuesByMode[from] ?? Object.values(valuesByMode)[0])
}

/** Adds a mode with a new id, which `addMode` takes to bring it back on redo. */
export function createMode(
  graph: SceneGraph,
  generateId: () => string,
  collectionId: string,
  name: string,
  copiedModeId?: string
): string | undefined {
  if (!graph.variableCollections.has(collectionId)) return undefined
  const modeId = generateId()
  addMode(graph, collectionId, modeId, name, copiedModeId)
  return modeId
}

/** Removes a mode, but for the last one, which a collection can't do without. */
export function removeMode(graph: SceneGraph, collectionId: string, modeId: string): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection || collection.modes.length < 2) return
  collection.modes = collection.modes.filter((mode) => mode.modeId !== modeId)
  if (modeId === collection.defaultModeId) collection.defaultModeId = collection.modes[0].modeId
  if (modeId === graph.activeMode.get(collectionId)) setDefaultActive(graph, collection)
  for (const variable of getVariablesForCollection(graph, collectionId))
    variable.valuesByMode = omit(variable.valuesByMode, [modeId])
}

export function renameMode(
  graph: SceneGraph,
  collectionId: string,
  modeId: string,
  name: string
): void {
  const modes = graph.variableCollections.get(collectionId)?.modes
  const renamed = modes?.find((mode) => mode.modeId === modeId)
  if (renamed) renamed.name = name
}

/** The modes with the default one first, which is how Figma tells which it is. */
export function modesDefaultFirst({
  modes,
  defaultModeId
}: VariableCollection): VariableCollectionMode[] {
  const rank = ({ modeId }: VariableCollectionMode) => (modeId === defaultModeId ? 0 : 1)
  return modes.toSorted((a, b) => rank(a) - rank(b))
}

export function setDefaultMode(graph: SceneGraph, collectionId: string, modeId: string): void {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection?.modes.some((mode) => mode.modeId === modeId)) return
  collection.defaultModeId = modeId
  const modes = modesDefaultFirst(collection)
  // Modes read from a file have their order written on them, which has to say the same.
  const isOrderWritten = modes.some(({ sortPosition }) => sortPosition)
  const positions = isOrderWritten
    ? siblingOrderKeys(modes.map(({ sortPosition }) => sortPosition))
    : []
  collection.modes = isOrderWritten
    ? modes.map((mode, index) => ({ ...mode, sortPosition: positions[index] }))
    : modes
}
