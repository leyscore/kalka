import type { SceneGraph, SceneNode, Variable, VariableCollection } from '@kalka/scene-graph'
import {
  mapVariableValueReferences,
  STYLE_LINK_FIELDS,
  variableValueReferences
} from '@kalka/scene-graph'

type IdMap = ReadonlyMap<string, string>

/** The variables some copied layers use, with their collections. */
export interface ClipboardVariables {
  /** The mode each collection was showing, by the collection's id. */
  activeModes: Array<[string, string]>
  variables: Variable[]
  collections: VariableCollection[]
}

/** What the ids of a snapshot from another document become in the one it is pasted into. */
export interface PastedIds {
  variables: IdMap
  collections: IdMap
  modes: IdMap
  styles: IdMap
}

const newIds = (ids: readonly string[]): IdMap =>
  new Map(ids.map((id) => [id, crypto.randomUUID()]))

/** An id's new name; what the snapshot does not hold keeps its own. */
const renamed = (ids: IdMap, id: string): string => ids.get(id) ?? id

/** Copies the variables bound on `nodes`, and those their values lead to. */
export function captureClipboardVariables(
  graph: SceneGraph,
  nodes: readonly SceneNode[]
): ClipboardVariables {
  const used = new Map<string, Variable>()
  const use = (id: string) => {
    const variable = graph.variables.get(id)
    if (!variable || used.has(id)) return
    used.set(id, variable)
    Object.values(variable.valuesByMode).flatMap(variableValueReferences).forEach(use)
  }
  for (const { boundVariables } of nodes) Object.values(boundVariables).forEach(use)

  const variables = [...used.values()]
  const collectionIds = new Set(variables.map(({ collectionId }) => collectionId))
  const collections = [...collectionIds].flatMap((id) => graph.variableCollections.get(id) ?? [])
  const activeModes = collections.flatMap(({ id }): ClipboardVariables['activeModes'] => {
    const mode = graph.activeMode.get(id)
    return mode ? [[id, mode]] : []
  })
  return structuredClone({ activeModes, variables, collections })
}

/**
 * Names a snapshot's variables anew for the document they go into, so that they never meet the
 * ones it has. `add` puts them there and `remove` takes them back.
 */
export function prepareClipboardVariables(graph: SceneGraph, copied: ClipboardVariables) {
  const ids = {
    variables: newIds(copied.variables.map(({ id }) => id)),
    collections: newIds(copied.collections.map(({ id }) => id)),
    modes: newIds(copied.collections.flatMap(({ modes }) => modes.map(({ modeId }) => modeId)))
  }
  const variableId = (id: string) => renamed(ids.variables, id)
  const modeId = (id: string) => renamed(ids.modes, id)

  const collections = copied.collections.map((collection) => ({
    ...collection,
    id: renamed(ids.collections, collection.id),
    modes: collection.modes.map((mode) => ({ ...mode, modeId: modeId(mode.modeId) })),
    defaultModeId: modeId(collection.defaultModeId),
    // Only some of a collection's variables may have been copied.
    variableIds: collection.variableIds.flatMap((id) => ids.variables.get(id) ?? [])
  }))
  const variables = copied.variables.map((variable) => ({
    ...variable,
    id: variableId(variable.id),
    collectionId: renamed(ids.collections, variable.collectionId),
    valuesByMode: Object.fromEntries(
      Object.entries(variable.valuesByMode).map(([mode, value]) => [
        modeId(mode),
        mapVariableValueReferences(value, variableId, modeId)
      ])
    )
  }))

  return {
    ids,
    add: () => {
      for (const collection of collections) graph.addCollection(structuredClone(collection))
      for (const variable of variables) graph.addVariable(structuredClone(variable))
      for (const [collection, mode] of copied.activeModes)
        if (ids.collections.has(collection) && ids.modes.has(mode))
          graph.activeMode.set(renamed(ids.collections, collection), modeId(mode))
    },
    remove: () => {
      for (const { id } of collections) graph.removeCollection(id)
    }
  }
}

/** Points a copied layer at the pasted variables, modes and styles: only the fields that name one. */
export function renameLayerReferences(node: SceneNode, ids: PastedIds): void {
  node.boundVariables = Object.fromEntries(
    Object.entries(node.boundVariables).map(([field, id]) => [field, renamed(ids.variables, id)])
  )
  node.variableModes = Object.fromEntries(
    Object.entries(node.variableModes).map(([collection, mode]) => [
      renamed(ids.collections, collection),
      renamed(ids.modes, mode)
    ])
  )
  for (const field of STYLE_LINK_FIELDS) {
    const style = node[field]
    if (style) node[field] = renamed(ids.styles, style)
  }
}
