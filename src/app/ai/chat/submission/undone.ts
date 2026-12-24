import { tryOnScopeDispose } from '@vueuse/core'
import type { UIMessage } from 'ai'
import type { Ref } from 'vue'

import { appendUndoneCallsContext } from '@/app/ai/chat/context'
import { undoOf, updateMessage, withUndo, type ReplyUndo } from '@/app/ai/chat/metadata'
import type { ChatInstance } from '@/app/ai/chat/submission/types'
import {
  onTurnUndoChanged,
  recordReplyTurn,
  undoToReport,
  type UndoReport
} from '@/app/ai/chat/turns'
import type { EditorStore } from '@/app/editor/active-store'

interface UndoRecordOptions {
  chat: Ref<ChatInstance | null>
  flush?: () => Promise<void>
  getEditor: () => EditorStore
}

/** Changes what a reply records of its undone edits; a reply that made none stays as it is. */
function amend(chat: ChatInstance, messageId: string, change: Partial<ReplyUndo>): void {
  updateMessage(chat, messageId, (message) => {
    const undo = undoOf(message)
    return undo ? withUndo(message, { ...undo, ...change }) : message
  })
}

function latestReplyId(chat: ChatInstance): string | undefined {
  return chat.messages.findLast((message) => message.role === 'assistant')?.id
}

/**
 * Keeps each reply's undone edits marked in the chat and tells the model about them. Undo and
 * Redo in the editor, as much as the chat's Revert and Restore, mark the calls they touch;
 * the next request carries a note with what changed since the model last heard.
 */
export function useUndoRecords({ chat: open, flush, getEditor }: UndoRecordOptions) {
  tryOnScopeDispose(
    onTurnUndoChanged((messageId, undone) => {
      const chat = open.value
      if (!chat?.messages.some((message) => message.id === messageId)) return
      amend(chat, messageId, { undone: [...undone] })
      void flush?.().catch(() => undefined)
    })
  )

  return {
    /** Runs one message and keeps its reply's edits, so they can be reverted and marked. */
    async withTurn(chat: ChatInstance, send: () => Promise<void>): Promise<void> {
      const previous = latestReplyId(chat)
      await send()
      const reply = latestReplyId(chat)
      if (!reply || reply === previous) return
      const undo = await recordReplyTurn(reply, getEditor())
      if (undo) updateMessage(chat, reply, (message) => withUndo(message, undo))
    },

    /**
     * Adds to `text` which edits the person undid or redid since the model last heard about it, and
     * returns the reports used, for `reported` to mark.
     */
    note(text: string, history: readonly UIMessage[]) {
      const reports = undoToReport(history)
      const undone = reports.flatMap(({ calls }) => calls.undone)
      const redone = reports.flatMap(({ calls }) => calls.redone)
      return { text: appendUndoneCallsContext(text, { undone, redone }), reports }
    },

    /** Records that `request` told the model about `reports`. */
    reported(chat: ChatInstance, reports: readonly UndoReport[], request: string): void {
      for (const { messageId, undone } of reports) {
        amend(chat, messageId, { reported: { undone: [...undone], in: request } })
      }
    }
  }
}
