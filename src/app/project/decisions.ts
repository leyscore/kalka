import { toRaw } from 'vue'

import {
  recordProjectDecision,
  removeProjectDecision,
  restoreProjectDecision,
  type ProjectDecision,
  type ProjectDecisionInput
} from '@kalka/scene-graph'

import { currentPersonName } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'

import { mirrorProjectMemory } from './folder'

/**
 * The project's decision journal, for every feature that settles something: keeping a version,
 * a review's verdict, a comparison. Each entry says what was kept, what was set aside and why, and
 * links to the artboards it is about. Entries are kept in the document, outside the undo history,
 * and every agent reads them with the project's rules.
 *
 * ```ts
 * recordDecision(store, {
 *   title: 'Versions of “Home”',
 *   chosen: 'Version B · Bold',
 *   rejected: ['Version A · Classic', 'Version C · Clean'],
 *   nodeIds: [keptArtboardId],
 *   source: 'versions'
 * })
 * ```
 */
export function recordDecision(store: EditorStore, input: ProjectDecisionInput): ProjectDecision {
  const decision = recordProjectDecision(toRaw(store.graph), {
    ...input,
    by: input.by?.trim() || currentPersonName()
  })
  mirrorProjectMemory(store)
  return decision
}

/** Takes a decision out of the journal, as an Undo after keeping a version does. */
export function removeDecision(store: EditorStore, decisionId: string): ProjectDecision | null {
  const removed = removeProjectDecision(toRaw(store.graph), decisionId)
  if (removed) mirrorProjectMemory(store)
  return removed
}

/** Puts a decision taken out back in the journal. */
export function restoreDecision(store: EditorStore, decision: ProjectDecision): void {
  restoreProjectDecision(toRaw(store.graph), decision)
  mirrorProjectMemory(store)
}

export type { ProjectDecision, ProjectDecisionInput } from '@kalka/scene-graph'
