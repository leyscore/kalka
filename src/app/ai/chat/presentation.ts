import { shallowReactive } from 'vue'

import { stripModelNotes } from '@/app/ai/chat/context'

/** What shows for a message whose own text was written for the model, by the message's id. */
const visibleText = shallowReactive(new Map<string, string>())

export const visibleMessageText = (messageId: string, text: string): string =>
  visibleText.get(messageId) ?? text

export function visibleUserMessageText(messageId: string, text: string): string {
  return visibleMessageText(messageId, stripModelNotes(text))
}

export function setVisibleMessageText(messageId: string, text: string): void {
  visibleText.set(messageId, text)
}

interface SendingChat {
  messages: ReadonlyArray<{ id: string; role: string }>
  sendMessage: (message: { text: string }) => Promise<void>
}

/** Macrotasks to wait for the chat to add the message it was given before showing its text. */
const MESSAGE_WAIT_TICKS = 20

/**
 * Sends `modelText` and shows `displayText` in its place as soon as the chat adds the message,
 * so the text the model gets never shows while it replies. Resolves with the sending, which the
 * caller awaits or not.
 */
export function sendShowing(chat: SendingChat, modelText: string, displayText: string) {
  const before = new Set(chat.messages.map((message) => message.id))
  const sent = chat.sendMessage({ text: modelText })
  const show = async () => {
    for (let tick = 0; tick < MESSAGE_WAIT_TICKS; tick++) {
      const added = chat.messages.find(
        (message) => message.role === 'user' && !before.has(message.id)
      )
      if (added) {
        setVisibleMessageText(added.id, displayText)
        return
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    }
  }
  void show()
  return sent
}
