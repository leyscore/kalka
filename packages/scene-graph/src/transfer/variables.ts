import type { Variable, VariableCollection } from '../types'
import { mapVariableValueReferences } from '../variables/unsupported'
import { transferredId, type VariableTransferReferences } from './references'

/** Refuses collections and variables that don't fit together, or that two things share an id of. */
function checkVariables(
  variables: readonly Variable[],
  collections: readonly VariableCollection[]
): void {
  const variableById = new Map(variables.map((variable) => [variable.id, variable]))
  const modesByCollection = new Map(
    collections.map(({ id, modes }) => [id, new Set(modes.map(({ modeId }) => modeId))])
  )
  if (variableById.size < variables.length || modesByCollection.size < collections.length)
    throw new Error('Duplicate source variable resource')

  const listed = new Set<string>()
  for (const { id, modes, defaultModeId, variableIds } of collections) {
    const ownModes = modesByCollection.get(id)
    if (ownModes?.size !== modes.length || !ownModes.has(defaultModeId))
      throw new Error(`Invalid modes for collection ${id}`)
    for (const variableId of variableIds) {
      if (variableById.get(variableId)?.collectionId !== id)
        throw new Error(`Invalid variable membership ${variableId} in ${id}`)
      listed.add(variableId)
    }
  }

  for (const { id, collectionId, valuesByMode } of variables) {
    if (!listed.has(id)) throw new Error(`Missing collection membership for ${id}`)
    const unknown = Object.keys(valuesByMode).find(
      (mode) => !modesByCollection.get(collectionId)?.has(mode)
    )
    if (unknown !== undefined) throw new Error(`Unknown mode ${unknown} for ${id}`)
  }
}

/** Refuses two things that would become one. */
function checkDistinct(references: VariableTransferReferences): void {
  for (const kind of ['variables', 'collections', 'modes'] as const) {
    const ids = references[kind]
    if (new Set(ids.values()).size < ids.size)
      throw new Error(`Colliding ${kind.slice(0, -1)} transfer mappings`)
  }
}

/** Copies of variables and their collections, as another document will hold them. */
export function prepareVariableTransfer(
  variables: readonly Variable[],
  collections: readonly VariableCollection[],
  references: VariableTransferReferences
): { variables: Variable[]; collections: VariableCollection[] } {
  checkVariables(variables, collections)
  checkDistinct(references)
  const variableId = (id: string) => transferredId(references.variables, id, 'variable')
  const collectionId = (id: string) => transferredId(references.collections, id, 'collection')
  const modeId = (id: string) => transferredId(references.modes, id, 'mode')

  const copyVariable = (variable: Variable): Variable => ({
    ...structuredClone(variable),
    id: variableId(variable.id),
    collectionId: collectionId(variable.collectionId),
    valuesByMode: Object.fromEntries(
      Object.entries(variable.valuesByMode).map(([mode, value]) => [
        modeId(mode),
        // An expression can name a mode of a library that the document doesn't hold.
        mapVariableValueReferences(value, variableId, (id) => references.modes.get(id) ?? id)
      ])
    )
  })
  const copyCollection = (collection: VariableCollection): VariableCollection => {
    const copy = structuredClone(collection)
    copy.id = collectionId(copy.id)
    copy.defaultModeId = modeId(copy.defaultModeId)
    copy.variableIds = copy.variableIds.map(variableId)
    for (const mode of copy.modes) mode.modeId = modeId(mode.modeId)
    return copy
  }
  return { variables: variables.map(copyVariable), collections: collections.map(copyCollection) }
}
