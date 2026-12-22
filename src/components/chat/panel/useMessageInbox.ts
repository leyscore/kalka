import { watch, type Ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { queuedChatPrompt, takeQueuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { useAIChat } from '@/app/ai/chat/use'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

/** The composer, which is there only once a model is set up. */
export interface MessageComposer {
  restoreDraft: (message: ChatSubmission) => void
  dropFiles: (files: File[]) => void
}

/**
 * Messages written elsewhere, on Home, in a comment or on the canvas: each is sent once the saved
 * conversation is back and the canvas is up, or left in the composer when it is only a draft.
 */
export function useMessageInbox(
  composer: Readonly<Ref<MessageComposer | null>>,
  send: (message: ChatSubmission) => Promise<void>
) {
  const t = useAIMessages()
  const { history, warmAgent } = useAIChat()
  let conversationReady = false
  let draft: ChatSubmission | null = null

  function placeDraft() {
    if (!draft || !composer.value) return
    composer.value.restoreDraft(draft)
    draft = null
  }

  async function collect() {
    const store = getActiveEditorStore()
    const prompt = takeQueuedChatPrompt(store)
    if (!prompt) return
    await store.canvasReady
    const { displayText = prompt.text, images = [], nodes = [], text: modelText } = prompt
    const message = { displayText, images, modelText, nodes }
    if (!prompt.draft) return send(message)
    draft = message
    placeDraft()
  }

  watch(composer, placeDraft)
  watch(queuedChatPrompt(), (prompt) => {
    if (conversationReady && prompt) void collect()
  })
  // Bringing the saved conversation back opens no connection and reads no credentials.
  void history.initialize().then(
    () => {
      conversationReady = true
      // A connected agent starts while the person writes; the direct models need no warm-up.
      warmAgent()
      return collect()
    },
    () => void toast.error(t.value.chatHistoryFailed)
  )
}
