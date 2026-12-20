import { groupBy, uniq } from 'es-toolkit'
import { effectScope, shallowRef, watch, type ShallowRef } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'

import { layersWrittenSince } from './activity'
import { ownAgentColor, presenceOf } from './registry'
import type { AgentPresence } from './types'

/**
 * What one of our agents finished on one page and the person has not looked at yet: the
 * top-level layers it wrote during the reply that just ended. The canvas marks them as done and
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
  /** When each of our agents last went from rest to work. */
  started: Map<string, number>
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

/**
 * An agent's presence changed from `before` to `after`: starting work notes the time, and
 * coming to rest records the layers it wrote since, one entry per page.
 */
function trackFinish(
  store: EditorStore,
  finishes: Finishes,
  before: AgentPresence | undefined,
  after: AgentPresence,
  now: number
): void {
  const resting = !before || before.status === 'idle'
  if (resting && after.status !== 'idle') {
    finishes.started.set(after.id, now)
    return
  }
  if (resting || after.status !== 'idle') return
  const since = finishes.started.get(after.id)
  finishes.started.delete(after.id)
  if (since === undefined) return
  const roots = uniq(
    layersWrittenSince(store, after.id, since).flatMap((id) => topLevelOf(store, id) ?? [])
  )
  if (roots.length === 0) return
  const pages = groupBy(roots, (root) => root.pageId)
  const fresh = Object.entries(pages).map(([pageId, entries]) => ({
    id: `finished-${++counter}`,
    agentId: after.id,
    agentName: after.name,
    color: ownAgentColor(store, after),
    pageId,
    nodeIds: uniq(entries.map((entry) => entry.id)).slice(-MAX_FINISHED_LAYERS),
    at: now
  }))
  const finished = new Set(fresh.flatMap((entry) => entry.nodeIds))
  finishes.work.value = [...without(finishes.work.value, finished), ...fresh].slice(
    -MAX_FINISHED_WORK
  )
}

function finishesOf(store: EditorStore): Finishes {
  const existing = finishesByStore.get(store)
  if (existing) return existing
  const finishes: Finishes = { work: shallowRef([]), started: new Map() }
  finishesByStore.set(store, finishes)
  // Detached: the store outlives the component that first asked, and its own scope ends with it.
  effectScope(true).run(() => {
    watch(
      presenceOf(store).agents,
      (agents, previous) => {
        const now = Date.now()
        const before = new Map(previous.map((agent) => [agent.id, agent]))
        for (const agent of agents) {
          const earlier = before.get(agent.id)
          if (earlier !== agent) trackFinish(store, finishes, earlier, agent, now)
        }
      },
      { flush: 'sync' }
    )
    // Selecting finished layers is looking at them: they leave the list to review.
    watch(
      () => store.state.selectedIds,
      (selected) => markReviewed(store, [...selected])
    )
  })
  return finishes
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
