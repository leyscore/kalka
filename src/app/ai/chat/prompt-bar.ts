import { shallowRef, toRaw } from 'vue'

import { askAboutSelection } from '@/app/ai/chat/ask-selection'
import { appendReferencedNodeContext, type ReferencedNode } from '@/app/ai/chat/context'
import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { isConfigured } from '@/app/ai/chat/storage'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { leadingMention, shownAgent } from '@/app/ai/chat/team'
import { useAIChat } from '@/app/ai/chat/use'
import { runAgentId } from '@/app/ai/tools/run'
import { versionCount } from '@/app/ai/versions/requests'
import type { VersionCount } from '@/app/ai/versions/themes'
import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'
import { flyToNextCreation } from '@/app/presence/fly-to-work'
import { presenceOf } from '@/app/presence/registry'
import { aiHidden } from '@/app/settings/preferences/store'
import { islandsOn } from '@/app/shell/workspace/layout'

/**
 * The agent asked on the spot: a field that opens just under the selection, with the model to
 * answer and the microphone, so a change is asked for without going to the chat. What is sent
 * goes to the document's conversation with the selection attached, and the work shows on the
 * canvas where it lands; the chat stays where it was.
 */
export interface SelectionPrompt {
  store: EditorStore
  /** The layers the request is about, as they were selected when the field opened. */
  nodeIds: string[]
  /** Opened from the microphone: the field listens at once. */
  dictate?: boolean
}

const open = shallowRef<SelectionPrompt | null>(null)

/** The field under the selection, while it is open. */
export function selectionPrompt() {
  return open
}

/** The document whose toolbar has given its place to the field that asks for a design. */
const asking = shallowRef<EditorStore | null>(null)

/** The field in the toolbar's place over the full-screen canvas, while it is open. */
export function canvasPrompt() {
  return asking
}

export function closeCanvasPrompt(): void {
  asking.value = null
}

/** What was typed there and not sent, by document. */
const canvasDrafts = new WeakMap<EditorStore, string>()

export function canvasPromptDraft(store: EditorStore): string {
  return canvasDrafts.get(store) ?? ''
}

export function keepCanvasPromptDraft(store: EditorStore, text: string): void {
  if (text.trim()) canvasDrafts.set(store, text)
  else canvasDrafts.delete(store)
}

/**
 * Opens the field under the selection. With nothing selected, the full-screen canvas opens the
 * one in the toolbar's place, and the docked editor its chat, as it does without an agent to ask.
 * From the microphone, the field listens as soon as it opens.
 */
export function promptAtSelection({ dictate = false } = {}): void {
  const store = getActiveEditorStore()
  const nodeIds = [...store.state.selectedIds]
  if (nodeIds.length === 0 && islandsOn.value && !aiHidden.value && !store.state.viewOnly) {
    asking.value = store
    return
  }
  if (nodeIds.length === 0 || aiHidden.value) {
    askAboutSelection()
    return
  }
  open.value = { store, nodeIds, dictate }
}

/** Versions of the selection: the chat opens with it attached and that many versions asked for. */
export function askForVersions(count: VersionCount): void {
  versionCount.value = count
  askAboutSelection()
}

export function closeSelectionPrompt(): void {
  open.value = null
}

function referencedNodes(store: EditorStore, ids: readonly string[]): ReferencedNode[] {
  return ids.flatMap((id) => {
    const node = store.graph.getNode(id)
    return node ? [{ id: node.id, name: node.name, type: node.type }] : []
  })
}

/**
 * Sends what was typed in the field to the document's agent, about the layers it was opened on.
 * Without a model to answer, the request waits in the chat's field while the chat shows how to
 * connect one.
 */
export function sendSelectionPrompt(text: string): void {
  const prompt = open.value
  const trimmed = text.trim()
  if (!prompt || !trimmed) return
  open.value = null
  const nodes = referencedNodes(prompt.store, prompt.nodeIds)
  if (!isConfigured.value) {
    queueChatPrompt(prompt.store, trimmed, { nodes, draft: true })
    useAIChat().activeTab.value = 'ai'
    return
  }
  queueChatPrompt(prompt.store, appendReferencedNodeContext(trimmed, nodes), {
    displayText: trimmed,
    nodes
  })
}

/**
 * Sends what was written in the toolbar's place to the document's main agent, or to the one it
 * names. The conversation opens only when the request has to wait there: no model answers yet, or
 * the main agent is still at work.
 */
export function sendCanvasPrompt(message: ChatSubmission): void {
  const store = asking.value
  if (!store) return
  asking.value = null
  const { displayText, images, modelText, nodes } = message
  const lead = presenceOf(store).agents.value.find(({ id }) => id === runAgentId(store))
  const busy = !leadingMention(displayText) && lead !== undefined && lead.status !== 'idle'
  const waits = !isConfigured.value || busy
  shownAgent(store).value = null
  queueChatPrompt(store, modelText, { displayText, images, nodes, draft: waits })
  if (waits) useAIChat().activeTab.value = 'ai'
}

/** Carries the field's draft to the chat, for a longer conversation about the same layers. */
export function continueInChat(text: string): void {
  const prompt = open.value
  if (!prompt) return
  open.value = null
  queueChatPrompt(prompt.store, text.trim(), {
    nodes: referencedNodes(prompt.store, prompt.nodeIds),
    draft: true
  })
  useAIChat().activeTab.value = 'ai'
}

/**
 * A design started from scratch (the tab bar's +, New design) opens on a field that asks what to
 * make, so it never starts on a blank screen. It goes once the person sends, chooses the empty
 * canvas, or the page gets a layer. Documents opened from a file, a link or a room never show it.
 */
const offeredStarts = new WeakSet<object>()
const startRevision = shallowRef(0)

export function offerStartPrompt(store: EditorStore): void {
  offeredStarts.add(toRaw(store))
  startRevision.value++
}

export function startPromptOffered(store: EditorStore): boolean {
  void startRevision.value
  return offeredStarts.has(toRaw(store))
}

export function dismissStartPrompt(store: EditorStore): void {
  offeredStarts.delete(toRaw(store))
  startRevision.value++
}

/** Starts the document from what was asked: the chat opens and sends it, as from Home. */
export function sendStartPrompt(store: EditorStore, text: string): void {
  const trimmed = text.trim()
  if (!trimmed) return
  dismissStartPrompt(store)
  if (isConfigured.value) {
    flyToNextCreation(store)
    queueChatPrompt(store, trimmed)
  } else queueChatPrompt(store, trimmed, { draft: true })
  useAIChat().activeTab.value = 'ai'
}
