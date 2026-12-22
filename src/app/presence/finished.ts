import { groupBy, partition, uniq } from 'es-toolkit'
import { effectScope, shallowRef, watch, type ShallowRef } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'

import { layersWrittenSince } from './activity'
import { ownAgentColor, presenceOf } from './registry'
import type { AgentPresence } from './types'

/**
 * What one of our agents finished on one page and the person has not looked at yet: the
 * top-level layers it wrote until its work ended. The canvas marks them as done and
 * the agents' inbox lists them to review, until the person selects them or dismisses them.
 */
export interface FinishedWork {
  id: string
  agentId: string
  agentName: string
  color: Color
  pageId: string
  /** Top-level layers of the page, in the order the agent last wrote them. */
  nodeIds: string[]
  at: number
}

/** Work kept to review; the oldest falls off first. */
export const MAX_FINISHED_WORK = 20
/** Layers one finish lists, so an agent that touched a whole page lists its screens, not more. */
export const MAX_FINISHED_LAYERS = 12

interface Finishes {
  work: ShallowRef<FinishedWork[]>
  /** When each of our agents last finished: what it wrote since is what it finishes next. */
  last: Map<string, number>
  /** Layers of agents that turned out to be still at work, to finish again with what follows. */
  reopened: Map<string, string[]>
}

const finishesByStore = new WeakMap<EditorStore, Finishes>()
let counter = 0

/** The page-level layer holding `nodeId` and its page, or null when it left the document. */
function topLevelOf(store: EditorStore, nodeId: string): { id: string; pageId: string } | null {
  let node = store.graph.getNode(nodeId)
  while (node?.parentId) {
    const parent = store.graph.getNode(node.parentId)
    if (parent?.type === 'CANVAS') return { id: node.id, pageId: parent.id }
    node = parent
  }
  return null
}

function without(work: FinishedWork[], ids: ReadonlySet<string>): FinishedWork[] {
  if (ids.size === 0) return work
  const next = work
    .map((entry) => {
      const kept = entry.nodeIds.filter((id) => !ids.has(id))
      return kept.length === entry.nodeIds.length ? entry : { ...entry, nodeIds: kept }
    })
    .filter((entry) => entry.nodeIds.length > 0)
  const changed = next.length !== work.length || next.some((entry, index) => entry !== work[index])
  return changed ? next : work
}

function finishesOf(store: EditorStore): Finishes {
  const existing = finishesByStore.get(store)
  if (existing) return existing
  const finishes: Finishes = { work: shallowRef([]), last: new Map(), reopened: new Map() }
  finishesByStore.set(store, finishes)
  // Detached: the store outlives the component that first asked, and its own scope ends with it.
  effectScope(true).run(() => {
    // Selecting finished layers is looking at them: they leave the list to review.
    watch(
      () => store.state.selectedIds,
      (selected) => markReviewed(store, [...selected])
    )
  })
  return finishes
}

/**
 * An agent's work is over: the layers it wrote since it last finished wait to be reviewed, one
 * entry per page. Whoever runs the agent says so, since an agent at rest may only be thinking.
 */
export function agentWorkEnded(store: EditorStore, { id: agentId }: Pick<AgentPresence, 'id'>) {
  const agent = presenceOf(store).agents.value.find((present) => present.id === agentId)
  if (!agent) return
  const { work, last, reopened } = finishesOf(store)
  const at = Date.now()
  const written = layersWrittenSince(store, agentId, last.get(agentId) ?? 0)
  const layers = [...(reopened.get(agentId) ?? []), ...written]
  last.set(agentId, at + 1)
  reopened.delete(agentId)
  const roots = layers.flatMap((id) => topLevelOf(store, id) ?? [])
  if (roots.length === 0) return
  const fresh = Object.entries(groupBy(roots, (root) => root.pageId)).map(([pageId, entries]) => ({
    id: `finished-${++counter}`,
    agentId,
    agentName: agent.name,
    color: ownAgentColor(store, agent),
    pageId,
    nodeIds: uniq(entries.map((entry) => entry.id)).slice(-MAX_FINISHED_LAYERS),
    at
  }))
  const finished = new Set(fresh.flatMap((entry) => entry.nodeIds))
  work.value = [...without(work.value, finished), ...fresh].slice(-MAX_FINISHED_WORK)
}

/** An agent thought to be done edits again: what it finished waits until it really ends. */
export function agentWorkResumed(store: EditorStore, { id: agentId }: Pick<AgentPresence, 'id'>) {
  const { work, reopened } = finishesOf(store)
  const [again, others] = partition(work.value, (entry) => entry.agentId === agentId)
  if (again.length === 0) return
  reopened.set(
    agentId,
    again.flatMap((entry) => entry.nodeIds)
  )
  work.value = others
}

/** Work our agents finished and the person has not reviewed yet, oldest first. */
export function finishedWork(store: EditorStore): ShallowRef<FinishedWork[]> {
  return finishesOf(store).work
}

/** The person looked at these layers: they no longer wait to be reviewed. */
export function markReviewed(store: EditorStore, nodeIds: readonly string[]): void {
  const finishes = finishesOf(store)
  finishes.work.value = without(finishes.work.value, new Set(nodeIds))
}

/** The person dismissed everything waiting to be reviewed. */
export function clearFinishedWork(store: EditorStore): void {
  finishesOf(store).work.value = []
}
