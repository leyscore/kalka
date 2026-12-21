import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'
import { computed, watch, type Ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { chatDocumentId } from '@/app/ai/chat/history/document'
import { useAIChat } from '@/app/ai/chat/use'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import { activeTab } from '@/app/tabs'

interface OpenConversationOptions {
  /** The running chat, let go whenever another conversation comes on screen. */
  chat: Ref<Chat<UIMessage> | null>
  /** Gives up a message still being prepared. */
  cancelSubmission: () => void
  /** Another document came on screen. */
  onDocumentChange: () => void
}

/** The conversation the panel shows: the saved one of the open document, or one chosen since. */
export function useOpenConversation({
  chat,
  cancelSubmission,
  onDocumentChange
}: OpenConversationOptions) {
  const t = useAIMessages()
  const { history } = useAIChat()
  /** Counts the conversations shown, so work begun for an earlier one can tell it is late. */
  let view = 0

  const reportHistory = () => toast.error(t.value.chatHistoryFailed)

  /** Starts showing something else. The answer tells whether it is still what is shown. */
  function leave(): () => boolean {
    cancelSubmission()
    view += 1
    return stillHere()
  }
  function stillHere(): () => boolean {
    const now = view
    return () => now === view
  }

  /** Stops the reply under way, then opens, starts or deletes a conversation. */
  async function change(action: () => Promise<unknown>) {
    const here = leave()
    try {
      await chat.value?.stop()
      await action()
      if (here()) chat.value = null
    } catch {
      reportHistory()
    }
  }

  // A new object each time, so a tab that took another document under the same id counts too.
  watch(
    () => ({ id: activeTab.value?.id, preparing: activeTab.value?.store.state.preparation }),
    async (tab, previous) => {
      const conversation = history.current.value?.id
      const here = leave()
      // A document being prepared has no conversation yet; the watcher runs again once it is.
      if (tab.preparing) return
      if (tab.id !== previous.id) {
        chat.value = null
        onDocumentChange()
      }
      const loaded = await history.initialize().then(
        () => true,
        () => false
      )
      if (!here()) return
      if (!loaded) reportHistory()
      // Another page of the same document keeps its conversation, and the reply under way.
      if (!loaded || history.current.value?.id !== conversation) chat.value = null
    }
  )

  /** Every saved conversation, the open one first when it is not saved yet. */
  const conversations = computed(() => {
    const open = history.current.value
    const saved = history.conversations.value
    const isSaved = saved.some(({ id }) => id === open?.id)
    const here = chatDocumentId(getActiveEditorStore())
    return (open && !isSaved ? [open, ...saved] : saved).map((conversation) => ({
      ...conversation,
      available: conversation.documentId === here
    }))
  })

  return {
    conversations,
    saved: computed(() =>
      history.conversations.value.some(({ id }) => id === history.current.value?.id)
    ),
    /** Pi keeps its own session, so a conversation it had before is only read. */
    keptByAgent: computed(() => !chat.value && history.current.value?.backend === 'harness'),
    stillHere,
    create: () => change(history.newChat),
    open: (id: string) => change(() => history.open(id)),
    remove: (id: string) => change(() => history.remove(id)),
    rename: (id: string, title: string) => history.rename(id, title).catch(reportHistory)
  }
}
