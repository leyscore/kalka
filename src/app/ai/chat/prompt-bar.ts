import { shallowRef, toRaw } from 'vue'

import { askAboutSelection } from '@/app/ai/chat/ask-selection'
import { appendReferencedNodeContext, type ReferencedNode } from '@/app/ai/chat/context'
import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import { isConfigured } from '@/app/ai/chat/storage'
import { useAIChat } from '@/app/ai/chat/use'
import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'
import { flyToNextCreation } from '@/app/presence/fly-to-work'
import { aiHidden } from '@/app/settings/preferences/store'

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
}

const open = shallowRef<SelectionPrompt | null>(null)

/** The field under the selection, while it is open. */
export function selectionPrompt() {
  return open
}

/**
 * Opens the field under the selection; with nothing selected, or no agent to ask, the chat opens
 * instead, as before.
 */
export function promptAtSelection(): void {
  const store = getActiveEditorStore()
  const nodeIds = [...store.state.selectedIds]
  if (nodeIds.length === 0 || aiHidden.value) {
    askAboutSelection()
    return
  }
  open.value = { store, nodeIds }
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
