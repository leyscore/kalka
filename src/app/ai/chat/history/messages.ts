import type { UIMessage } from 'ai'
import { toRaw } from 'vue'

import {
  attachmentsForMessage,
  setMessageAttachments
} from '@/app/ai/attachment/presentation/store'
import type { ConversationMessage } from '@/app/ai/chat/history/types'
import { isToolUIPart } from '@/app/ai/chat/parts'
import {
  setVisibleMessageText,
  visibleMessageText,
  visibleUserMessageText
} from '@/app/ai/chat/presentation'
import { settleMessage } from '@/app/ai/chat/settle'
import { messageText } from '@/app/ai/chat/transcript'
import { readToolChange, setToolChange } from '@/app/ai/tools/changes/store'

/** The longest title taken from a conversation's first request. */
const TITLE_LENGTH = 120

/**
 * The copies of messages that are over. The chat replaces a message to change it, so the same
 * object still holds what was copied; only the last one can be written to as it streams.
 */
const settledCopies = new WeakMap<UIMessage, UIMessage>()

function copyMessage(live: UIMessage, last: boolean): UIMessage {
  const message = toRaw(live)
  if (last) return structuredClone(message)
  const known = settledCopies.get(message)
  if (known) return known
  const copy = structuredClone(message)
  settledCopies.set(message, copy)
  return copy
}

/** The conversation as it is saved, apart from the live chat; its messages must not be edited. */
export function snapshotMessages(messages: UIMessage[]): ConversationMessage[] {
  return messages.map((message, index) => {
    const { id, role } = message
    const shown = role === 'user' ? visibleUserMessageText : visibleMessageText
    const calls = message.parts.filter((part) => isToolUIPart(part))
    return {
      message: copyMessage(message, index === messages.length - 1),
      displayText: shown(id, messageText(message)),
      attachments: attachmentsForMessage(id).value.map((item) => structuredClone(toRaw(item))),
      toolChanges: calls.flatMap(({ toolCallId }) => {
        const change = readToolChange(toolCallId)
        return change ? structuredClone(toRaw(change)) : []
      })
    }
  })
}

/** The messages of a saved conversation, with what each one shows put back where it is read. */
export function restoreMessages(messages: ConversationMessage[]): UIMessage[] {
  return messages.map(({ message, displayText, attachments, toolChanges = [] }) => {
    if (displayText !== undefined) setVisibleMessageText(message.id, displayText)
    setMessageAttachments(message.id, attachments)
    for (const change of toolChanges) setToolChange(change)
    // Nothing runs in a reopened conversation; a reply saved mid-way no longer reads as running.
    return settleMessage(structuredClone(message), { stopped: false })
  })
}

/** What a conversation is called until someone names it: its first request, on one line. */
export function fallbackTitle(messages: UIMessage[]): string {
  const first = messages.find((message) => message.role === 'user')
  if (!first) return ''
  const shown = visibleUserMessageText(first.id, messageText(first))
  return shown.replace(/\s+/g, ' ').trim().slice(0, TITLE_LENGTH)
}
