import type { ChatStatus, UIMessage } from 'ai'

import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'

/** What stands in for a message's own text and attachments, for a preview that stores neither. */
export interface MessagePresentation {
  text?: string
  attachments?: AttachmentPresentation[]
}

/** The text of a message, whatever else its parts hold. */
export function messageText(message: UIMessage): string {
  let text = ''
  for (const part of message.parts) if (part.type === 'text') text += part.text
  return text
}

/**
 * Whether the agent is at work with nothing on screen to show for it: before the reply's first
 * part, between two steps, and once a tool call has answered.
 */
export function isAwaitingAgent(messages: readonly UIMessage[], status: ChatStatus): boolean {
  if (status !== 'submitted' && status !== 'streaming') return false
  const reply = messages.at(-1)
  if (reply?.role !== 'assistant') return true
  const latest = reply.parts.at(-1)
  if (!latest || latest.type === 'step-start') return true
  const answered =
    'toolCallId' in latest &&
    (latest.state === 'output-available' || latest.state === 'output-error')
  return answered || status === 'submitted'
}

/** What the chat offers on its latest turns, each naming the message it is offered on. */
export interface TurnOffers {
  /** The last reply, to write again. */
  regenerate?: string
  /** A last request that got no reply at all: it is asked again, not an older reply. */
  retry?: string
  /** The last request, to reword. */
  edit?: string
}

/** Nothing is offered while the agent works, or in a conversation that is only read. */
export function turnOffers(messages: readonly UIMessage[], idle: boolean): TurnOffers {
  const last = messages.at(-1)
  if (!idle || !last) return {}
  return {
    regenerate: last.role === 'assistant' ? last.id : undefined,
    retry: last.role === 'user' ? last.id : undefined,
    edit: messages.findLast((message) => message.role === 'user')?.id
  }
}
