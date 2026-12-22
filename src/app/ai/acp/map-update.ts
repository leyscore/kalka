import type { SessionUpdate } from '@agentclientprotocol/sdk'
import type { UIMessageChunk } from 'ai'

import { failureDetail } from '@/app/ai/chat/tool-calls/output'

type SegmentKind = 'text' | 'reasoning'
type Update<Kind extends SessionUpdate['sessionUpdate']> = Extract<
  SessionUpdate,
  { sessionUpdate: Kind }
>
type ToolCall = Update<'tool_call'>
type ToolProgress = ToolCall | Update<'tool_call_update'>

export interface UpdateMapper {
  /** The chat chunks for one agent update, in the order the agent sent it. */
  map: (update: SessionUpdate) => UIMessageChunk[]
  /** Ends the text or thought still open, before the reply finishes. */
  close: () => UIMessageChunk[]
}

/** The text a tool answered with; images and diffs have none. */
function toolText(content: ToolProgress['content']): string | undefined {
  const texts = (content ?? []).flatMap((item) =>
    item.type === 'content' && item.content.type === 'text' ? [item.content.text] : []
  )
  return texts.length > 0 ? texts.join('\n') : undefined
}

function toolStart({ toolCallId, title, rawInput }: ToolCall): UIMessageChunk[] {
  if (!title) console.warn('[ACP] Tool call without title:', toolCallId)
  const call = { toolCallId, toolName: title || 'unknown', providerExecuted: true, title }
  const start: UIMessageChunk = { type: 'tool-input-start', ...call }
  return rawInput ? [start, { type: 'tool-input-available', ...call, input: rawInput }] : [start]
}

/** How a tool ended, once it did. */
function toolEnd({ status, toolCallId, rawOutput, content }: ToolProgress): UIMessageChunk[] {
  const call = { toolCallId, providerExecuted: true }
  if (status === 'completed') {
    return [{ type: 'tool-output-available', ...call, output: rawOutput ?? toolText(content) }]
  }
  if (status === 'failed') {
    const errorText = toolText(content)?.trim() || failureDetail(rawOutput) || 'Tool call failed'
    return [{ type: 'tool-output-error', ...call, errorText }]
  }
  return []
}

/**
 * Maps one prompt's agent updates to chat chunks. Text and thoughts arrive as many small chunks;
 * each run of them becomes one part, and a tool call or a change between text and thought starts
 * the next one, so the reply reads in the order the agent worked.
 */
export function createUpdateMapper(prefix: string): UpdateMapper {
  let open: { kind: SegmentKind; id: string } | null = null
  let segments = 0

  function close(): UIMessageChunk[] {
    if (!open) return []
    const { kind, id } = open
    open = null
    return [{ type: `${kind}-end`, id }]
  }

  function append(kind: SegmentKind, delta: string): UIMessageChunk[] {
    if (!delta) return []
    if (open?.kind === kind) return [{ type: `${kind}-delta`, id: open.id, delta }]
    const ended = close()
    segments += 1
    const id = `${kind}-${prefix}-${segments}`
    open = { kind, id }
    return [...ended, { type: `${kind}-start`, id }, { type: `${kind}-delta`, id, delta }]
  }

  /** What a tool adds comes after the text before it; a step that adds nothing splits nothing. */
  function afterText(chunks: UIMessageChunk[]): UIMessageChunk[] {
    return chunks.length > 0 ? [...close(), ...chunks] : chunks
  }

  function map(update: SessionUpdate): UIMessageChunk[] {
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        if (update.content.type === 'text') return append('text', update.content.text)
        console.warn('[ACP] Unhandled content type:', update.content.type)
        return []
      case 'agent_thought_chunk':
        return update.content.type === 'text' ? append('reasoning', update.content.text) : []
      case 'tool_call':
        return afterText([...toolStart(update), ...toolEnd(update)])
      case 'tool_call_update':
        return afterText(toolEnd(update))
      default:
        return []
    }
  }

  return { map, close }
}
