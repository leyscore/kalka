import type { ComponentPropertyType, SceneNode, Variable, VariableCollection } from '../types'

/** What the ids of one document become in another. */
type IdMap = ReadonlyMap<string, string>

export interface VariableTransferReferences {
  variables: IdMap
  collections: IdMap
  modes: IdMap
}

export interface NodeTransferReferences extends VariableTransferReferences {
  nodes: IdMap
  styles: IdMap
  properties: IdMap
  /** The type of each component property, by the id it has in the source. */
  propertyTypes: ReadonlyMap<string, ComponentPropertyType>
}

/** The new id of something, which has to be part of the transfer. */
export function transferredId(ids: IdMap, id: string, kind: string): string {
  const newId = ids.get(id)
  if (newId) return newId
  throw new Error(`Missing ${kind} transfer mapping: ${id}`)
}

/** Maps each id to itself, to check references that already have their new ids. */
export function unchangedIds(ids: Iterable<string>): Map<string, string> {
  const unchanged = new Map<string, string>()
  for (const id of ids) unchanged.set(id, id)
  return unchanged
}

/** The types of the properties that layers define. Two definitions with one id must agree. */
export function definedPropertyTypes(
  layers: Iterable<Pick<SceneNode, 'componentPropertyDefinitions'>>
): Map<string, ComponentPropertyType> {
  const types = new Map<string, ComponentPropertyType>()
  for (const { componentPropertyDefinitions } of layers) {
    for (const { id, type } of componentPropertyDefinitions) {
      if ((types.get(id) ?? type) !== type) throw new Error(`Conflicting property type ${id}`)
      types.set(id, type)
    }
  }
  return types
}

/** The id that layers name a shared style by, for the layer that defines it. */
export function definedStyleId(
  layer: Pick<SceneNode, 'sharedStyleType' | 'source'>
): string | null {
  return layer.sharedStyleType === null ? null : layer.source.id || null
}

export function modeIds(collections: Iterable<VariableCollection>): Set<string> {
  const ids = new Set<string>()
  for (const { modes } of collections) for (const { modeId } of modes) ids.add(modeId)
  return ids
}

/** References for variables that keep their ids. */
export function unchangedVariableReferences(
  variables: readonly Variable[],
  collections: readonly VariableCollection[]
): VariableTransferReferences {
  return {
    variables: unchangedIds(variables.map(({ id }) => id)),
    collections: unchangedIds(collections.map(({ id }) => id)),
    modes: unchangedIds(modeIds(collections))
  }
}
