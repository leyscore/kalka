/**
 * The choices of the token import dialog: where each collection of the files goes, and each of
 * its modes. Selects work on strings, so a target is written `new`, `skip` or `existing:<id>`.
 */
import type {
  CollectionTarget,
  DesignTokenBundle,
  ModeTarget,
  TokenImportOptions
} from '@kalka/core/io/formats/design-tokens'
import type { SceneGraph, VariableCollection } from '@kalka/scene-graph'

type ImportChoice = TokenImportOptions['collections'][number]
type ReadCollection = DesignTokenBundle['collections'][number]

const EXISTING = 'existing:'

export function existingKey(id: string): string {
  return EXISTING + id
}

export function targetKey(target: CollectionTarget | ModeTarget): string {
  if (target.kind !== 'existing') return target.kind
  return existingKey('modeId' in target ? target.modeId : target.collectionId)
}

function existingId(key: string): string | undefined {
  return key.startsWith(EXISTING) ? key.slice(EXISTING.length) : undefined
}

export function modeTarget(key: string, name: string): ModeTarget {
  const modeId = existingId(key)
  if (modeId !== undefined) return { kind: 'existing', modeId }
  return key === 'skip' ? { kind: 'skip' } : { kind: 'new', name }
}

/** A collection's choice once its target is picked, each mode sent to the one of its name. */
export function collectionChoice(
  graph: SceneGraph,
  key: string,
  { name, modes }: ReadCollection
): ImportChoice {
  const collectionId = existingId(key)
  if (collectionId === undefined) {
    const target: CollectionTarget = key === 'skip' ? { kind: 'skip' } : { kind: 'new', name }
    return { target, modes: modes.map((mode) => ({ kind: 'new', name: mode.name })) }
  }
  const known = graph.variableCollections.get(collectionId)?.modes ?? []
  return {
    target: { kind: 'existing', collectionId },
    modes: modes.map((mode) => {
      const match = known.find((other) => other.name === mode.name)
      return modeTarget(match ? existingKey(match.modeId) : 'new', mode.name)
    })
  }
}

function hasMode(collection: VariableCollection, target: ModeTarget): boolean {
  return (
    target.kind !== 'existing' || collection.modes.some((mode) => mode.modeId === target.modeId)
  )
}

/** Whether every collection and mode chosen is still there; an undo can take one away. */
export function choicesHold(graph: SceneGraph, { collections }: TokenImportOptions): boolean {
  return collections.every(({ target, modes }) => {
    if (target.kind !== 'existing') return true
    const collection = graph.variableCollections.get(target.collectionId)
    return collection !== undefined && modes.every((mode) => hasMode(collection, mode))
  })
}
