import { devStatusTargetsOf, frameReview, setFrameReady } from '@kalka/scene-graph'

import { editHandoff } from '@/app/comments/handoff-undo'
import { currentPersonName } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'
import { runFrameAutomations } from '@/app/frame-automations/run'

export interface ReviewTarget {
  id: string
  ready: boolean
}

/**
 * The frame or section holding the whole selection, the nearest one that can take a dev status,
 * which can be marked ready for development.
 */
export function reviewTargetOf(
  { graph }: EditorStore,
  selected: ReadonlySet<string>
): ReviewTarget | null {
  const targets = new Set([...selected].map((id) => devStatusTargetsOf(graph, id).at(0)))
  const [id] = targets
  if (!id || targets.size > 1) return null
  return { id, ready: frameReview(graph, id)?.status === 'ready' }
}

/** Marks a frame ready for development, which starts its automations, or back to draft. */
export function toggleReady(store: EditorStore, { id, ready }: ReviewTarget): void {
  editHandoff(store, 'Change dev status', () =>
    setFrameReady(store.graph, id, ready ? null : currentPersonName())
  )
  if (!ready) runFrameAutomations(store, id)
}
