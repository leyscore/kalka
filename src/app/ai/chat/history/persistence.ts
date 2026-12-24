import type { UIMessage } from 'ai'
import { ref, type Ref } from 'vue'

import { fallbackTitle, snapshotMessages } from '@/app/ai/chat/history/messages'
import type { Conversation, ConversationStore } from '@/app/ai/chat/history/types'

/** The conversation that shows. */
export interface OpenConversation {
  current: Ref<Conversation | null>
  messages: Ref<UIMessage[]>
  /** It belongs to another document: it is read, never added to. */
  readOnly: Ref<boolean>
}

interface SaveOptions {
  store: Pick<ConversationStore, 'write' | 'select'>
  /** The conversation's messages as they are now, and whether its last reply was cut off. */
  content: () => { messages: UIMessage[]; interrupted: boolean }
  saved: () => Promise<void>
}

/** A snapshot waiting for the writes before it. */
interface PendingWrite {
  snapshot: Conversation
}

/**
 * Saves the open conversation, one write at a time and in order. The snapshot is taken at once,
 * so what follows, such as switching conversations, cannot change it. A failed write shows as
 * `storageError` until a later one succeeds.
 */
export function createHistoryPersistence(
  { current, messages, readOnly }: OpenConversation,
  { store, content, saved }: SaveOptions
) {
  const storageError = ref(false)
  let tail: Promise<void> = Promise.resolve()
  let waiting: PendingWrite | null = null

  /** The open conversation as it should be saved, or null when there is nothing to save. */
  function capture(): Conversation | null {
    const conversation = current.value
    if (!conversation || readOnly.value) return null
    const { messages: live, interrupted } = content()
    const named = conversation.titleSource !== 'fallback'
    // A draft nobody wrote in or named is not a conversation yet.
    if (live.length === 0 && !named) return null
    messages.value = live
    const snapshot: Conversation = {
      ...conversation,
      title: named ? conversation.title : fallbackTitle(live),
      updatedAt: new Date().toISOString(),
      interrupted,
      messages: snapshotMessages(live)
    }
    current.value = snapshot
    return snapshot
  }

  async function write(pending: PendingWrite): Promise<void> {
    if (waiting === pending) waiting = null
    const { snapshot } = pending
    try {
      await store.write(snapshot)
      await store.select(snapshot.documentId, snapshot.id)
      storageError.value = false
      await saved()
    } catch (error) {
      storageError.value = true
      throw error
    }
  }

  function flush(): Promise<void> {
    const snapshot = capture()
    if (!snapshot) return tail
    // A reply streams faster than a slow disk writes: only the newest snapshot of a conversation
    // is worth its turn.
    if (waiting?.snapshot.id === snapshot.id) {
      waiting.snapshot = snapshot
      return tail
    }
    const pending: PendingWrite = { snapshot }
    waiting = pending
    tail = tail.catch(() => undefined).then(() => write(pending))
    return tail
  }

  return { flush, storageError }
}
