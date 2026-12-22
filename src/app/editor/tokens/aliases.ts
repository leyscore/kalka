import type { Color, SceneGraph, Variable } from '@kalka/scene-graph'

import { aliasTarget } from '@/app/editor/tokens/values'

/** A variable another one can point at, as the variable picker lists it. */
export interface AliasCandidate {
  id: string
  name: string
  collection: string
  color?: Color
}

/** The variable and every one that reaches it through aliases, in any mode. */
function dependents(graph: SceneGraph, id: string): Set<string> {
  const pointingAt = new Map<string, string[]>()
  for (const { id: from, valuesByMode } of graph.variables.values()) {
    for (const value of Object.values(valuesByMode)) {
      const target = aliasTarget(value)
      if (target === undefined) continue
      const sources = pointingAt.get(target)
      if (sources) sources.push(from)
      else pointingAt.set(target, [from])
    }
  }
  const reached = new Set([id])
  // A set hands out what is added to it while it is walked.
  for (const next of reached) for (const source of pointingAt.get(next) ?? []) reached.add(source)
  return reached
}

/**
 * The variables a token can point at: those of its type, except itself and the ones that lead
 * back to it, since a loop resolves to nothing.
 */
export function aliasCandidates(graph: SceneGraph, { id, type }: Variable): AliasCandidate[] {
  const looping = dependents(graph, id)
  const candidates: AliasCandidate[] = []
  for (const other of graph.variables.values()) {
    if (other.type !== type || looping.has(other.id)) continue
    candidates.push({
      id: other.id,
      name: other.name,
      collection: graph.variableCollections.get(other.collectionId)?.name ?? '',
      color: type === 'COLOR' ? graph.resolveColorVariable(other.id) : undefined
    })
  }
  return candidates
}
