import type { UIMessage } from 'ai'
import { toRaw } from 'vue'

import { earlyEndOf, withEarlyEnd, type EarlyEnd } from '@/app/ai/chat/metadata'
import { isReasoningUIPart, isTextUIPart, isToolUIPart } from '@/app/ai/chat/parts'

export interface SettleOptions {
  /** How the reply ended, when that is known; one left mid-way counts as cut off. */
  end?: EarlyEnd
  /** Whether a call changed the document; unknown for a conversation reopened later. */
  changed?: (toolCallId: string) => boolean
}

function unfinishedCallError(toolCallId: string, changed: SettleOptions['changed']): string {
  if (!changed) return 'The reply ended before this call reported back.'
  return changed(toolCallId)
    ? 'The reply ended while this call ran. It changed the document, but its result never arrived.'
    : 'The reply ended before this call finished. It did not change the document.'
}

/**
 * A reply as it stands once it ended without finishing, stopped or failed: nothing in it still
 * reads as running. Reasoning and text are done, and a call that never reported back fails
 * with what happened to the document, which the model reads on the next request.
 */
export function settleMessage(live: UIMessage, { end, changed }: SettleOptions = {}): UIMessage {
  // The chat's messages are reactive; the settled one is built from plain values, so the
  // conversation can still be saved with `structuredClone`.
  const message = toRaw(live)
  const parts = message.parts.map((part): UIMessage['parts'][number] => {
    if ((isReasoningUIPart(part) || isTextUIPart(part)) && part.state === 'streaming') {
      return { ...part, state: 'done' }
    }
    if (
      isToolUIPart(part) &&
      (part.state === 'input-streaming' || part.state === 'input-available')
    ) {
      return {
        ...part,
        state: 'output-error',
        input: part.input,
        errorText: unfinishedCallError(part.toolCallId, changed)
      }
    }
    return part
  })
  const settled = parts.some((part, index) => part !== message.parts[index])
  // A saved reply says how it ended. One without content has nothing to say was cut off.
  const known = earlyEndOf(message)
  const written = parts.some(({ type }) => type !== 'step-start')
  const ended = known ?? end ?? (settled ? 'cut-off' : null)
  const told = ended === known || (ended === 'cut-off' && !written)
  if (!settled && told) return live
  const reply = { ...message, parts }
  return told || !ended ? reply : withEarlyEnd(reply, ended)
}
