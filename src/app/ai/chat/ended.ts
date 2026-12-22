import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'

import { currentRun } from '@/app/ai/tools'
import { settleAgentComments } from '@/app/comments/agent-run'
import type { EditorStore } from '@/app/editor/active-store'

import { updateMessage } from './metadata'
import { settleMessage } from './settle'

/** How a reply ended, as the chat reports it. */
export interface ReplyEnd {
  message: UIMessage
  isAbort: boolean
  isDisconnect: boolean
  isError: boolean
}

export function endedUnfinished({ isAbort, isDisconnect, isError }: Omit<ReplyEnd, 'message'>) {
  return isAbort || isDisconnect || isError
}

/**
 * Settles what an agent's reply leaves behind, however it ended. Comments it worked on get its
 * answer, or show that it stopped. An unfinished reply no longer reads as running once its last
 * edit landed, and the model learns which of its calls changed the document.
 */
export async function settleReply(
  chat: Chat<UIMessage>,
  store: EditorStore,
  end: ReplyEnd,
  agent: { name?: string; lane?: string }
): Promise<void> {
  const failed = endedUnfinished(end)
  const { message } = end
  const answered = settleAgentComments(store.graph, { failed, message, agentName: agent.name })
  if (answered.length > 0) store.requestRender()
  if (!failed) return
  const run = currentRun(store, agent.lane)
  await run.settled()
  updateMessage(chat, message.id, (reply) =>
    settleMessage(reply, {
      end: end.isAbort ? 'stopped' : 'cut-off',
      changed: (toolCallId) => run.changedCalls.has(toolCallId)
    })
  )
}
