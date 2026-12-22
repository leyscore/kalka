import type { UIMessage } from 'ai'
import { ref, shallowRef } from 'vue'

import {
  chatDocumentId,
  resolveChatDocumentId,
  type ChatDocumentEditor
} from '@/app/ai/chat/history/document'
import { createConversationStore } from '@/app/ai/chat/history/idb'
import { restoreMessages } from '@/app/ai/chat/history/messages'
import { createHistoryPersistence } from '@/app/ai/chat/history/persistence'
import { createHistorySession } from '@/app/ai/chat/history/session'
import type {
  Conversation,
  ConversationMeta,
  ConversationStore,
  HistoryChat,
  HistoryRuntime
} from '@/app/ai/chat/history/types'
import { createMutex } from '@/app/runtime/mutex'

/** The editor a conversation was opened in, and which untitled document it showed then. */
interface Owner {
  /** Weak, so the history does not keep a closed document's editor alive. */
  editor: WeakRef<ChatDocumentEditor>
  recoveryId: string
}

/**
 * The conversations of the documents you open: which one shows, its messages, and every saved
 * one. What the chat does to them runs one action after another, in the order it was asked.
 */
export function createConversationHistory<TChat extends HistoryChat>(
  runtime: HistoryRuntime<TChat>,
  store: ConversationStore = createConversationStore()
) {
  const current = shallowRef<Conversation | null>(null)
  const messages = shallowRef<UIMessage[]>([])
  const conversations = ref<ConversationMeta[]>([])
  /** The open conversation belongs to another document: it is read, never added to. */
  const readOnly = ref(false)
  const busy = ref(false)
  let owner: Owner | null = null

  const session = createHistorySession({
    save: () => flush(),
    release: () => runtime.resetChat()
  })
  const { flush, storageError } = createHistoryPersistence({
    store,
    current,
    messages,
    readOnly,
    saved: refresh,
    content: () => ({
      messages: session.chat?.messages ?? messages.value,
      interrupted: session.interrupted
    })
  })

  const acquire = createMutex()
  async function inTurn<Result>(action: () => Promise<Result>): Promise<Result> {
    const done = await acquire()
    busy.value = true
    try {
      return await action()
    } finally {
      busy.value = false
      done()
    }
  }

  async function refresh(): Promise<void> {
    conversations.value = await store.list()
  }

  function ownBy(editor: ChatDocumentEditor): void {
    owner = { editor: new WeakRef(editor), recoveryId: editor.getRecoveryId() }
  }

  async function show(conversation: Conversation): Promise<void> {
    const editor = runtime.getEditor()
    ownBy(editor)
    session.restoreInterrupted(conversation.interrupted)
    readOnly.value = conversation.documentId !== chatDocumentId(editor)
    current.value = conversation
    messages.value = restoreMessages(conversation.messages)
    // A draft nobody wrote in or named has no saved row to select.
    const draft = conversation.messages.length === 0 && conversation.titleSource === 'fallback'
    if (!draft) await store.select(conversation.documentId, conversation.id)
  }

  async function showDraft(): Promise<void> {
    const editor = runtime.getEditor()
    const documentId = await resolveChatDocumentId(editor, store)
    const now = new Date().toISOString()
    await show({
      id: crypto.randomUUID(),
      documentId,
      documentName: editor.state.documentName,
      title: '',
      titleSource: 'fallback',
      createdAt: now,
      updatedAt: now,
      profileId: runtime.profileId(),
      backend: runtime.backend(),
      interrupted: false,
      messages: []
    })
    await refresh()
  }

  /**
   * Whether the open conversation's document is the one the editor shows, under a new identity:
   * saved for the first time, moved, or renamed. A recovered document is another one.
   */
  function documentMoved(editor: ChatDocumentEditor, documentId: string): boolean {
    if (!current.value || readOnly.value || current.value.documentId === documentId) return false
    return owner?.editor.deref() === editor && owner.recoveryId === editor.getRecoveryId()
  }

  async function followDocument(editor: ChatDocumentEditor, documentId: string): Promise<void> {
    if (!current.value) return
    await flush()
    const { documentName } = editor.state
    await store.reassignDocument(current.value.documentId, documentId, documentName)
    current.value = { ...current.value, documentId, documentName }
    await refresh()
  }

  /** Shows the conversation last open in the editor's document, or a new one. */
  async function showDocument(): Promise<void> {
    const editor = runtime.getEditor()
    const documentId = await resolveChatDocumentId(editor, store)
    if (documentMoved(editor, documentId)) await followDocument(editor, documentId)
    if (current.value?.documentId === documentId) {
      readOnly.value = false
      ownBy(editor)
      return
    }
    await session.detach()
    const selected = await store.getSelected(documentId)
    const conversation = selected ? await store.read(selected) : null
    if (conversation?.documentId === documentId) {
      await show(conversation)
      await refresh()
    } else await showDraft()
  }

  /**
   * Whether the open transcript can go on in a new session. An ACP agent or a model is given the
   * conversation so far; Pi's harness keeps a state of its own, which a transcript lacks.
   */
  function resumable(): boolean {
    if (session.chat || !current.value?.messages.length) return true
    return runtime.backend() !== 'harness' && current.value.backend !== 'harness'
  }

  async function connect(): Promise<TChat | null> {
    if (readOnly.value && owner?.editor.deref() === runtime.getEditor()) return null
    await showDocument()
    if (!resumable()) return null
    const editor = runtime.getEditor()
    const chat = await runtime.ensureChat(messages.value, current.value?.id)
    if (runtime.getEditor() !== editor) {
      // You moved to another document while the chat was made for this one.
      await chat?.stop()
      await runtime.resetChat()
      return null
    }
    if (chat) session.attach(chat)
    return chat
  }

  async function open(id: string): Promise<void> {
    if (current.value?.id === id) return
    await session.detach()
    const conversation = await store.read(id)
    if (conversation) await show(conversation)
  }

  async function rename(id: string, title: string): Promise<void> {
    const name = title.trim()
    const retitle = () => {
      if (name && current.value?.id === id) {
        current.value = { ...current.value, title: name, titleSource: 'manual' }
      }
    }
    if (name && current.value?.id === id && current.value.messages.length === 0) {
      // Naming a draft is what saves it.
      retitle()
      await flush()
    }
    await store.rename(id, title)
    retitle()
    await refresh()
  }

  async function remove(id: string): Promise<void> {
    if (current.value?.id === id) {
      await session.detach()
      current.value = null
      messages.value = []
    }
    await store.remove(id)
    if (current.value) await refresh()
    else await showDraft()
  }

  return {
    current,
    messages,
    conversations,
    readOnly,
    busy,
    storageError,
    flush,
    initialize: () => inTurn(showDocument),
    ensureChat: () => inTurn(connect),
    newChat: () =>
      inTurn(async () => {
        await session.detach()
        await showDraft()
      }),
    open: (id: string) => inTurn(() => open(id)),
    rename: (id: string, title: string) => inTurn(() => rename(id, title)),
    remove: (id: string) => inTurn(() => remove(id))
  }
}
