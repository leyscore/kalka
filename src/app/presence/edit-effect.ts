import type { DocumentChange } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'
import { planReveal, revealEnd, type AgentEdit, type RevealStep } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { flyToCreation } from '@/app/presence/fly-to-work'
import { agentAnimationsEnabled } from '@/app/shell/motion'

import { holdOnCanvas, releaseOnCanvas, revealOnCanvas } from './canvas-scene'
import type { AgentHandle } from './registry'

/** New layers one edit keeps hidden until its reveal; the outermost come first. */
export const MAX_HELD_LAYERS = 64
/** A burst of calls can overlap rather than leaving the design behind the agent. */
export const MAX_REVEAL_QUEUE_MS = 100
const MAX_REVEAL_MS = 480
/**
 * A new layer waits this long before its content fades in, which is when the outline of its
 * section settles on it, and what keeps a frame's background ahead of the blocks it holds.
 */
export const PAINT_LEAD_MS = 80

/** What an edit created and which text it wrote, from what it changed on its page. */
export function agentEditFromChange(change: DocumentChange): AgentEdit {
  return {
    // Parents first, which is also how a reveal chooses among many.
    created: change.created.map((node) => node.id),
    written: change.updated
      .filter((update) => update.fields !== null && 'text' in update.fields.after.values)
      .map((update) => update.id)
  }
}

/** When each agent's queued reveals end, on the `performance.now()` clock. */
const revealQueues = new WeakMap<AgentHandle, number>()

/** Forgets an agent's queued reveals, as when its run ends. */
export function stopAgentReveals(agent: AgentHandle): void {
  revealQueues.delete(agent)
}

/** Fit the entire stagger, including nested blocks and queued edits, in one visual beat.
 * Keep the fade duration intact and compress only the gaps between start times. */
function queueReveal(
  agent: AgentHandle | null | undefined,
  steps: RevealStep[],
  now: number
): RevealStep[] {
  if (steps.length === 0) return steps
  const previous = agent ? revealQueues.get(agent) : undefined
  const wait = Math.min(MAX_REVEAL_QUEUE_MS, Math.max(0, (previous ?? now) - now))
  const lead = wait + PAINT_LEAD_MS
  const last = Math.max(...steps.map((step) => step.delay))
  const fade = Math.max(...steps.map((step) => step.duration))
  const budget = Math.max(0, MAX_REVEAL_MS - lead - fade)
  const scale = last > budget ? budget / last : 1
  const queued = steps.map((step) => ({ ...step, delay: lead + step.delay * scale }))
  if (agent) revealQueues.set(agent, now + revealEnd(queued))
  return queued
}

/**
 * When each block of an edit starts loading, in painter's order: a block waits until the block
 * holding it has started to show its content, so a frame's background is there before what sits
 * on it, the page's first and the cards last. Steps come in document order, parents first, and
 * keep at least the delay they were planned with.
 */
export function paintersOrder(graph: SceneGraph, steps: readonly RevealStep[]): RevealStep[] {
  const contentAt = new Map<string, number>()
  const ordered: RevealStep[] = []
  for (const step of steps) {
    let holder = graph.getNode(step.id)?.parentId
    while (holder && !contentAt.has(holder)) holder = graph.getNode(holder)?.parentId
    const delay = Math.max(step.delay, holder ? (contentAt.get(holder) ?? 0) : 0)
    contentAt.set(step.id, delay + PAINT_LEAD_MS)
    ordered.push({ ...step, delay })
  }
  return ordered
}

/**
 * Show an agent's edit as it happens: its new blocks load
 * one by one in painter's order, top to bottom and each frame's background before what it holds,
 * each fading in. Only the canvas animates: the document already holds the whole edit, and
 * nothing here waits, so the tool's result is never delayed.
 */
export function showAgentEdit(
  store: EditorStore,
  edit: AgentEdit,
  options: { agent?: AgentHandle | null }
): void {
  try {
    flyToCreation(store, edit.created)
    const reducedMotion = !agentAnimationsEnabled.value
    const planned = paintersOrder(
      store.graph,
      planReveal(store.graph, edit, { reducedMotion, typing: false, blocks: true })
    )
    const steps = queueReveal(options.agent, planned, performance.now())
    revealOnCanvas(store, steps)
    // New layers the reveal leaves out, past its limit or hidden, show now.
    const revealed = new Set(steps.map((step) => step.id))
    releaseOnCanvas(
      store,
      edit.created.filter((id) => !revealed.has(id))
    )
  } catch (error) {
    // Showing the edit is decoration; it must never turn a finished edit into a failed call.
    console.warn('[Agent edit effect]', error)
    releaseOnCanvas(store, edit.created)
  }
}

/** New layers an agent's call is creating, kept hidden until `showAgentEdit` reveals them. */
export interface CreationHold {
  /** Stops holding layers created from now on; those held wait for their reveal. */
  stop(): void
  /** Shows every layer held, as when the call failed and nothing will be revealed. */
  release(): void
}

/**
 * Keeps the layers an agent's call creates hidden from the moment they exist, so they do not
 * show while the call lays them out and loads their fonts and then disappear to animate in.
 * Only the outermost new layers are held, since their children show with them. Nothing is
 * held when agents' edits do not animate, and each held layer shows by itself after a while.
 */
export function holdAgentCreations(store: EditorStore): CreationHold {
  if (!agentAnimationsEnabled.value) return { stop: () => undefined, release: () => undefined }
  const created = new Set<string>()
  const held: string[] = []
  // oxlint-disable-next-line kalka/no-created-without-loaded -- An agent's call creates its layers one by one; those a page loads meanwhile are not its own.
  const stopListening = store.onEditorEvent('node:created', (node) => {
    created.add(node.id)
    if (held.length >= MAX_HELD_LAYERS || (node.parentId && created.has(node.parentId))) return
    held.push(node.id)
    holdOnCanvas(store, [node.id])
  })
  return {
    stop: stopListening,
    release: () => {
      stopListening()
      releaseOnCanvas(store, held)
    }
  }
}
