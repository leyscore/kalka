import { isEqual, uniqBy } from 'es-toolkit'
import { shallowRef, watch, type WatchStopHandle } from 'vue'

import { locale } from '@kalka/vue'

import { resolveReferencedNodes, type ReferencedNode } from '@/app/ai/chat/context'
import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import type { DictationFailure } from '@/app/ai/dictation/types'
import type { EditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'

import { startSegmentedSpeech, type SegmentedSpeech } from './segments'
import WALKTHROUGH_INSTRUCTIONS from './walkthrough.md?raw'

/**
 * A walkthrough brief, as one briefs a designer: the person talks while clicking the layers they
 * mean, and each thing said is kept with the layers shown while saying it. Recording ends in a
 * review where every moment can be corrected or dropped before the agent gets the brief.
 */
export type BriefPhase = 'starting' | 'preparing' | 'recording' | 'transcribing' | 'review'

export interface BriefMoment {
  /** The layers selected while this was said; none for something said about the whole page. */
  nodes: ReferencedNode[]
  text: string
  /** When the moment began, in milliseconds since the recording started. */
  at: number
}

export interface BriefSession {
  store: EditorStore
  phase: BriefPhase
  startedAt: number
  moments: BriefMoment[]
  /** The microphone's level, 0 to 1, while recording. */
  level: number
}

export type BriefFailure = DictationFailure | 'unavailable'

/** A recording longer than this stops by itself, so a forgotten microphone does not run on. */
export const MAX_BRIEF_MS = 10 * 60_000
/** A selection changed this soon after the last one still belongs to the same moment. */
const SAME_MOMENT_MS = 900

const session = shallowRef<BriefSession | null>(null)
const failure = shallowRef<BriefFailure | null>(null)

/** The brief being recorded or reviewed, as it changes. */
export function briefSession() {
  return session
}

/** Why the last recording could not start or ended without words, until the next one. */
export function briefFailure() {
  return failure
}

let speech: SegmentedSpeech | null = null
let stopWatching: WatchStopHandle | null = null
let limit: ReturnType<typeof setTimeout> | undefined

/** The session as it is now, read again after a wait: another call may have changed it. */
function currentSession(): BriefSession | null {
  return session.value
}

function update(patch: Partial<BriefSession>): void {
  const current = session.value
  if (current) session.value = { ...current, ...patch }
}

function selectedNodes(store: EditorStore): ReferencedNode[] {
  return resolveReferencedNodes(store.graph, [...store.state.selectedIds])
}

function release(): void {
  stopWatching?.()
  stopWatching = null
  clearTimeout(limit)
  speech = null
}

/** A new moment when the person shows other layers; a quick change of mind stays one moment. */
function followSelection(store: EditorStore): void {
  stopWatching = watch(
    () => [...store.state.selectedIds],
    () => {
      const current = session.value
      if (current?.phase !== 'recording' || !speech) return
      const nodes = selectedNodes(store)
      const last = current.moments.at(-1)
      if (last && isEqual(last.nodes, nodes)) return
      const at = Date.now() - current.startedAt
      if (last && at - last.at < SAME_MOMENT_MS) {
        update({ moments: [...current.moments.slice(0, -1), { ...last, nodes }] })
        return
      }
      speech.cut()
      update({ moments: [...current.moments, { nodes, text: '', at }] })
    }
  )
}

/** Starts recording a brief for the document; the layers selected now are the first moment's. */
export async function startBrief(store: EditorStore): Promise<void> {
  if (session.value) return
  failure.value = null
  session.value = { store, phase: 'starting', startedAt: Date.now(), moments: [], level: 0 }
  const started = await startSegmentedSpeech({
    lang: navigator.language || locale.get(),
    onPreparing: () => update({ phase: 'preparing' }),
    onLevel: (level) => {
      if (session.value?.phase === 'recording') update({ level })
    }
  })
  // Cancelled while the microphone or the model was getting ready.
  if (currentSession()?.store !== store) {
    if (started.ok) started.speech.cancel()
    return
  }
  if (!started.ok) {
    session.value = null
    failure.value = started.failure
    return
  }
  speech = started.speech
  const startedAt = Date.now()
  update({
    phase: 'recording',
    startedAt,
    moments: [{ nodes: selectedNodes(store), text: '', at: 0 }]
  })
  followSelection(store)
  limit = setTimeout(() => void stopBrief(), MAX_BRIEF_MS)
}

/** Ends the recording and transcribes it; what was said is shown for review. */
export async function stopBrief(): Promise<void> {
  const current = session.value
  const active = speech
  if (current?.phase !== 'recording' || !active) return
  release()
  update({ phase: 'transcribing', level: 0 })
  const texts = await active.stop()
  // Cancelled while transcribing.
  const latest = currentSession()
  if (latest?.store !== current.store) return
  const moments = latest.moments
    .map((moment, index) => ({ ...moment, text: texts[index] ?? '' }))
    .filter((moment) => moment.text.trim().length > 0)
  if (moments.length === 0) {
    session.value = null
    failure.value = 'no-speech'
    return
  }
  update({ phase: 'review', moments })
}

/** Drops the brief, whatever it is doing. */
export function cancelBrief(): void {
  speech?.cancel()
  release()
  session.value = null
}

export function editBriefMoment(index: number, text: string): void {
  const current = session.value
  if (current?.phase !== 'review') return
  update({
    moments: current.moments.map((moment, at) => (at === index ? { ...moment, text } : moment))
  })
}

export function removeBriefMoment(index: number): void {
  const current = session.value
  if (current?.phase !== 'review') return
  const moments = current.moments.filter((_, at) => at !== index)
  if (moments.length === 0) cancelBrief()
  else update({ moments })
}

/** Selects a moment's layers, to see what was shown while it was said. */
export function showBriefMoment(index: number): void {
  const current = session.value
  const moment = current?.moments[index]
  if (!current || !moment) return
  const ids = moment.nodes.map((node) => node.id).filter((id) => current.store.graph.getNode(id))
  if (ids.length === 0) return
  current.store.select(ids)
  current.store.zoomToSelection()
}

/** The layers of one moment, as the model reads them: identifiers and labels only. */
function layersLine(nodes: readonly ReferencedNode[]): string {
  if (nodes.length === 0) return 'Showing: nothing selected (the page as a whole)'
  const layers = nodes.map((node) =>
    JSON.stringify({ id: node.id, type: node.type, name: node.name })
  )
  return `Showing: ${layers.join(', ')}`
}

/** The brief as the model reads it: its instructions, then each moment with its layers. */
export function briefPrompt(moments: readonly BriefMoment[]): string {
  const parts = moments.map(
    (moment, index) =>
      `Moment ${index + 1}\n${layersLine(moment.nodes)}\nSaid: ${JSON.stringify(moment.text.trim())}`
  )
  return `${WALKTHROUGH_INSTRUCTIONS.trim()}\n\n${parts.join('\n\n')}`
}

/** The brief as the conversation shows it: what was said, numbered, with the layers' names. */
export function briefDisplayText(moments: readonly BriefMoment[], title: string): string {
  const lines = moments.map((moment, index) => {
    const names = moment.nodes.map((node) => node.name).join(', ')
    return `${index + 1}. ${names ? `[${names}] ` : ''}${moment.text.trim()}`
  })
  return `${title}\n${lines.join('\n')}`
}

/** Hands the reviewed brief to the document's agent, in its conversation. */
export function sendBrief(title: string): void {
  const current = session.value
  if (current?.phase !== 'review') return
  const moments = current.moments.filter((moment) => moment.text.trim().length > 0)
  if (moments.length === 0) return
  const nodes = uniqBy(
    moments.flatMap((moment) => moment.nodes),
    (node) => node.id
  ).filter((node) => current.store.graph.getNode(node.id))
  queueChatPrompt(current.store, briefPrompt(moments), {
    displayText: briefDisplayText(moments, title),
    nodes
  })
  session.value = null
  useLeftPanel().show('ai')
}
