import { computed, markRaw, ref, type Ref } from 'vue'

import { appendProjectInstructions } from '@/app/ai/chat/context'
import { readProjectInstructions } from '@/app/ai/chat/instructions'
import { sendShowing, setVisibleMessageText } from '@/app/ai/chat/presentation'
import { showAttachments } from '@/app/ai/chat/submission/attachments'
import { submissionProblem, type SubmissionProblem } from '@/app/ai/chat/submission/errors'
import type { ChatInstance, ChatSubmission } from '@/app/ai/chat/submission/types'
import { useUndoRecords } from '@/app/ai/chat/submission/undone'
import { restoreTurn, revertTurn } from '@/app/ai/chat/turns'
import type { EditorStore } from '@/app/editor/active-store'

interface SubmissionOptions {
  /** The chat that shows. A message may find it gone, or made for a model no longer chosen. */
  chat: Ref<ChatInstance | null>
  /** Gives one that can be asked, or null when none can. */
  ensureChat: () => Promise<ChatInstance | null>
  getEditor: () => EditorStore
  /** Saves the conversation as it is. */
  flush?: () => Promise<void>
  /** A new attempt starts: what the last one failed on no longer shows. */
  clearFailure: () => void
  report: (problem: SubmissionProblem) => void
}

/** One message on its way to the chat. */
interface Attempt {
  /** Whether the chat has it: after that, a failure must not hand it back to the composer. */
  sent: boolean
}

function idle(chat: ChatInstance | null): boolean {
  return !chat || chat.status === 'ready' || chat.status === 'error'
}

/** Sends what the composer holds, and asks again, rewords or takes back what was already sent. */
export function useChatSubmission(options: SubmissionOptions) {
  const { chat } = options
  const preparing = ref(false)
  /** The latest message sent; one that was cancelled or replaced meanwhile stops on its own. */
  let latest: Attempt | null = null
  const undone = useUndoRecords(options)

  function fail(error: unknown): void {
    console.error('Chat error:', error)
    options.report(submissionProblem(error))
  }

  /** Saves the conversation; the history itself shows when that fails. */
  async function save(): Promise<void> {
    await options.flush?.().catch(() => undefined)
  }

  /** Runs one request to its end and keeps the edits of its reply. A failure shows in the chat. */
  function reply(asked: ChatInstance, request: () => Promise<void>): Promise<void> {
    return undone.withTurn(asked, () => request().catch(() => undefined))
  }

  async function deliver(
    to: ChatInstance,
    submission: ChatSubmission,
    attempt: Attempt
  ): Promise<void> {
    if (submission.images.length === 0 && submission.nodes.length === 0) {
      attempt.sent = true
      await reply(to, () => sendShowing(to, submission.modelText, submission.displayText))
      return
    }
    const { request, sending } = await showAttachments(to, options.getEditor(), submission)
    // Preparing images takes a while, and the chat may have been left or cleared since.
    const abandoned = latest !== attempt || chat.value !== to
    if (submission.images.length > 0 && abandoned) return
    attempt.sent = true
    sending?.()
    await reply(to, () => to.sendMessage(request))
  }

  /** Adds what the model has not been told: edits undone since, and the project's own rules. */
  async function brief(to: ChatInstance, submission: ChatSubmission) {
    const note = undone.note(submission.modelText, to.messages)
    // What the document's folder tells its agent: its rules with the first request, and the
    // skills and documents this request names.
    const first = to.messages.length === 0
    const editor = options.getEditor()
    const rules = await readProjectInstructions(editor, submission.displayText, first)
    const modelText = appendProjectInstructions(note.text, rules)
    return { briefed: { ...submission, modelText }, reports: note.reports }
  }

  /**
   * Resolves to false when the message never reached the chat. The composer then takes the
   * submission back, attachments included, so their previews stay alive until it decides.
   */
  async function submit(submission: ChatSubmission): Promise<boolean> {
    const withImages = submission.images.length > 0
    const refuse = () => {
      if (withImages) options.report('request-failed')
      return false
    }
    if (preparing.value || !idle(chat.value)) return refuse()

    const attempt: Attempt = { sent: false }
    latest = attempt
    preparing.value = withImages
    options.clearFailure()
    try {
      const to = await options.ensureChat()
      if (!to || latest !== attempt) return refuse()
      chat.value = markRaw(to)
      const { briefed, reports } = await brief(to, submission)
      const before = new Set(to.messages.map((message) => message.id))
      await deliver(to, briefed, attempt)
      const request = to.messages.find(({ id, role }) => role === 'user' && !before.has(id))
      if (request) undone.reported(to, reports, request.id)
      return true
    } catch (error) {
      fail(error)
      return attempt.sent
    } finally {
      await save()
      if (latest === attempt) preparing.value = false
    }
  }

  function readyChat(): ChatInstance | null {
    return preparing.value || !idle(chat.value) ? null : chat.value
  }

  /**
   * The chat to ask again with. A key or model changed since the chat was made, such as after a
   * failure that sent the user to Settings, makes `ensureChat` rebuild it with the same messages.
   */
  async function chatToAskAgain(): Promise<ChatInstance | null> {
    const ready = readyChat()
    if (!ready) return null
    try {
      const rebuilt = await options.ensureChat()
      // Another tab or a new message took the chat over while it was being made.
      if (chat.value !== ready) return null
      if (rebuilt && rebuilt !== ready) chat.value = markRaw(rebuilt)
      return rebuilt
    } catch (error) {
      fail(error)
      return null
    }
  }

  /** Asks again for the last reply, undoing its edits when it can, or for an unanswered request. */
  async function regenerate(): Promise<void> {
    const to = await chatToAskAgain()
    const last = to?.messages.at(-1)
    if (!to || !last) return
    options.clearFailure()
    if (last.role === 'assistant') revertTurn(last.id)
    try {
      await reply(to, () => to.regenerate({ messageId: last.id }))
    } finally {
      await save()
    }
  }

  /** Replaces the last user message and asks again, undoing the old reply's edits when it can. */
  async function resend(messageId: string, text: string): Promise<void> {
    const to = await chatToAskAgain()
    const reworded = text.trim()
    if (!to || !reworded) return
    const index = to.messages.findLastIndex((message) => message.role === 'user')
    if (to.messages[index]?.id !== messageId) return
    options.clearFailure()
    for (const old of to.messages.slice(index + 1)) {
      if (old.role === 'assistant') revertTurn(old.id)
    }
    // Replies after the edited message are replaced; what it reported needs a new report.
    const note = undone.note(reworded, to.messages.slice(0, index))
    setVisibleMessageText(messageId, reworded)
    try {
      await reply(to, () => to.sendMessage({ messageId, text: note.text }))
      undone.reported(to, note.reports, messageId)
    } finally {
      await save()
    }
  }

  /** Undoes or redoes a reply's edits; the history change marks them for the chat and the model. */
  async function step(change: (messageId: string) => boolean, messageId: string): Promise<void> {
    if (readyChat() && change(messageId)) await save()
  }

  return {
    busy: computed(() => preparing.value),
    cancel(): void {
      latest = null
      preparing.value = false
    },
    stop: () => chat.value?.stop(),
    submit,
    regenerate,
    resend,
    revert: (messageId: string) => step(revertTurn, messageId),
    restore: (messageId: string) => step(restoreTurn, messageId)
  }
}
