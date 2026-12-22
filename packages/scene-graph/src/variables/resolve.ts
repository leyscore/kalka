import type { SceneGraph } from '../index'
import type { Color } from '../primitives'
import type { Variable, VariableValue } from '../types'
import { isUnsupportedVariableValue } from './unsupported'

/**
 * The mode of a layer when neither it nor what it is in asks for one: the one that the editor
 * shows (`active`), or the collection's own (`default`), as other tools read a saved document.
 */
export type VariableModeFallback = 'active' | 'default'

export function getActiveModeId(graph: SceneGraph, collectionId: string): string {
  return graph.activeMode.get(collectionId) || defaultModeId(graph, collectionId)
}

function defaultModeId(graph: SceneGraph, collectionId: string): string {
  return graph.variableCollections.get(collectionId)?.defaultModeId ?? ''
}

export function getNodeVariableModeId(
  graph: SceneGraph,
  nodeId: string,
  collectionId: string,
  fallback: VariableModeFallback = 'active'
): string {
  const asking = graph.closest(nodeId, ({ variableModes }) => Boolean(variableModes[collectionId]))
  if (asking) return asking.variableModes[collectionId]
  const modeOf = fallback === 'active' ? getActiveModeId : defaultModeId
  return modeOf(graph, collectionId)
}

/** A variable's own value in a mode, else in the default one, else in any. */
function valueInMode(
  graph: SceneGraph,
  { collectionId, valuesByMode }: Variable,
  modeId: string
): VariableValue | undefined {
  for (const id of [modeId, defaultModeId(graph, collectionId)]) {
    // A mode's id can be the name of something that every object has.
    const value = Object.hasOwn(valuesByMode, id) ? valuesByMode[id] : undefined
    if (value !== undefined) return value
  }
  return Object.values(valuesByMode)[0]
}

/**
 * What a variable is worth in a mode, the active one by default, through the variables that it
 * stands for. Nothing for one that stands for itself in the end, nor for an expression that only
 * Figma computes. `visited` has variables that are being resolved already.
 */
export function resolveVariable(
  graph: SceneGraph,
  variableId: string,
  modeId?: string,
  visited: ReadonlySet<string> = new Set()
): VariableValue | undefined {
  const seen = new Set(visited)
  let mode = modeId
  let id = variableId
  for (;;) {
    const variable = graph.variables.get(id)
    if (!variable || seen.has(id)) return undefined
    seen.add(id)
    // Modes of one name can have one id across collections, so an alias is asked for the same.
    mode ??= getActiveModeId(graph, variable.collectionId)
    const value = valueInMode(graph, variable, mode)
    if (isUnsupportedVariableValue(value)) return undefined
    if (typeof value !== 'object' || !('aliasId' in value)) return value
    id = value.aliasId
  }
}

/** The same in the mode that a layer is in. */
export function resolveVariableForNode(
  graph: SceneGraph,
  nodeId: string,
  variableId: string,
  fallback?: VariableModeFallback
): VariableValue | undefined {
  const collectionId = graph.variables.get(variableId)?.collectionId
  if (collectionId === undefined) return undefined
  const modeId = getNodeVariableModeId(graph, nodeId, collectionId, fallback)
  return resolveVariable(graph, variableId, modeId)
}

function asColor(value: VariableValue | undefined): Color | undefined {
  return typeof value === 'object' && 'r' in value ? value : undefined
}

function asNumber(value: VariableValue | undefined): number | undefined {
  return typeof value === 'number' ? value : undefined
}

export function resolveColorVariable(graph: SceneGraph, variableId: string): Color | undefined {
  return asColor(resolveVariable(graph, variableId))
}

export function resolveNumberVariable(graph: SceneGraph, variableId: string): number | undefined {
  return asNumber(resolveVariable(graph, variableId))
}

export function resolveColorVariableForNode(
  ...asked: Parameters<typeof resolveVariableForNode>
): Color | undefined {
  return asColor(resolveVariableForNode(...asked))
}

export function resolveNumberVariableForNode(
  ...asked: Parameters<typeof resolveVariableForNode>
): number | undefined {
  return asNumber(resolveVariableForNode(...asked))
}

export function resolveStringVariableForNode(
  ...asked: Parameters<typeof resolveVariableForNode>
): string | undefined {
  const value = resolveVariableForNode(...asked)
  return typeof value === 'string' ? value : undefined
}
