import { intersection } from 'es-toolkit/array'

import type { SceneGraph } from '../'
import type { LayerPropertyGroup } from './groups'
import { diffLayers, type LayerChange } from './layers'
import { applyLayerChanges, changedOnBothSides } from './merge'
import { applyVariableChanges, diffVariables, type VariableChange } from './variables'

/**
 * A whole document compared and merged, as Figma's branch review covers it: its layers, with
 * components and styles among them, and its variables.
 */

export interface DocumentChanges {
  layers: LayerChange[]
  variables: VariableChange[]
}

/** What differs between two states of a document. */
export function diffDocument(before: SceneGraph, after: SceneGraph): DocumentChanges {
  return { layers: diffLayers(before, after), variables: diffVariables(before, after) }
}

export interface DocumentMerge {
  /** What the incoming state changed since the base. */
  changes: DocumentChanges
  /** IDs of layers and variables the target also changed since the base. */
  conflicts: Set<string>
  /** For a layer both sides changed, the property families both changed. */
  conflictGroups: Map<string, Set<LayerPropertyGroup>>
}

/**
 * The changes `incoming` made since `base`, and which meet changes `target` made since then.
 * Without a base, the target is the base and every difference is the incoming one's.
 */
export function documentMerge(
  base: SceneGraph | null,
  target: SceneGraph,
  incoming: SceneGraph
): DocumentMerge {
  const changes = diffDocument(base ?? target, incoming)
  const own: DocumentChanges = base ? diffDocument(base, target) : { layers: [], variables: [] }
  const ownLayers = new Map(own.layers.map((change) => [change.id, change.groups]))
  const conflictGroups: DocumentMerge['conflictGroups'] = new Map()
  for (const { id, groups } of changes.layers) {
    const ownGroups = ownLayers.get(id)
    if (ownGroups) conflictGroups.set(id, new Set(intersection(groups, ownGroups)))
  }
  const variables = changedOnBothSides(changes.variables, own.variables)
  return { changes, conflicts: new Set([...conflictGroups.keys(), ...variables]), conflictGroups }
}

/**
 * Applies chosen changes of `from` to `target` as one edit: variables first, so layers bound to
 * a new variable find it. Returns the IDs of the changes that could not be placed.
 */
export function applyDocumentChanges(
  target: SceneGraph,
  from: SceneGraph,
  { layers, variables }: DocumentChanges
): string[] {
  const unplacedVariables = applyVariableChanges(target, from, variables)
  return unplacedVariables.concat(applyLayerChanges(target, from, layers))
}
