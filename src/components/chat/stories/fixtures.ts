import type { ChatStatus, UIMessage } from 'ai'
import { toUint8Array } from 'js-base64'

type Part = UIMessage['parts'][number]

export interface Conversation {
  id: string
  title: string
  status: ChatStatus
  messages: UIMessage[]
}

/** A picture kept in the story as base64. */
export function png(base64: string): Blob {
  return new Blob([new Uint8Array(toUint8Array(base64))], { type: 'image/png' })
}

export function text(words: string): Part {
  return { type: 'text', text: words }
}

export function thought(words: string, state: 'done' | 'streaming' = 'done'): Part {
  return { type: 'reasoning', state, text: words }
}

/** A call that came back, unless `rest` says how it ended otherwise. */
export function call(tool: string, id: string, input: object, rest: object = {}): Part {
  const part = { type: `tool-${tool}`, toolCallId: id, state: 'output-available', input, ...rest }
  return part as Part
}

export function request(id: string, words: string): UIMessage {
  return { id, role: 'user', parts: [text(words)] }
}

export function reply(id: string, parts: Part[], metadata?: UIMessage['metadata']): UIMessage {
  return { id, role: 'assistant', parts, ...(metadata ? { metadata } : {}) }
}

const dashboard = [
  request('request', 'Build an expense dashboard with summary cards and a chart.'),
  reply('response', [
    thought('I’ll inspect the frame, then arrange the summary cards and spending chart.'),
    call(
      'create_frame',
      'create-dashboard',
      { name: 'Expenses' },
      { output: { id: 'frame-42', name: 'Expenses' } }
    ),
    text(
      'Created the **expense dashboard**.\n\n- Three summary cards\n- Monthly spending chart\n- Recent transactions\n\nWould you like a dark variant?'
    )
  ])
]

const palette = [
  request('palette-request', 'Try a warmer palette, keeping the text accessible.'),
  reply('palette-response', [
    thought('Comparing contrast ratios against the cream background…', 'streaming'),
    call('set_fills', 'palette', { color: '#fef3c7' }, { state: 'input-available' })
  ])
]

const missingLayer = [
  request('error-request', 'Rename the selected layer.'),
  reply('error-response', [
    call(
      'rename_node',
      'rename',
      { id: 'deleted-layer' },
      { state: 'output-error', errorText: 'The selected layer no longer exists.' }
    ),
    text('I couldn’t find that layer. Select another layer and try again.')
  ])
]

/** The last request failed before any reply, so the chat ends with it. */
const unanswered = [
  request('failed-first-request', 'Add a card.'),
  reply('failed-first-response', [text('Added a card to the page.')]),
  request('failed-request-unanswered', 'Give it more padding.')
]

/** Reverted from the chat; conversations store the mark in the reply's metadata. */
const reverted = [
  request('reverted-request', 'Make the header blue.'),
  reply(
    'reverted-response',
    [
      call(
        'set_fill',
        'fill',
        { id: 'header', color: '#2563eb' },
        { output: { id: 'header', name: 'Header' } }
      ),
      text('The header is now blue.')
    ],
    { reverted: true }
  )
]

const LONG_TITLE =
  'Review the complete onboarding flow across desktop and mobile, including accessibility and empty states'

/** Fresh copies, since each story writes in its own. */
export function conversations(): Conversation[] {
  const chat = (
    id: string,
    title: string,
    messages: UIMessage[] = [],
    status: ChatStatus = 'ready'
  ): Conversation => ({ id, title, status, messages: structuredClone(messages) })
  return [
    chat('dashboard', 'Monthly expense dashboard', dashboard),
    chat('streaming', 'Explore a warmer color palette', palette, 'streaming'),
    chat('error', 'Update a layer that no longer exists', missingLayer, 'error'),
    chat('failed-request', 'Card spacing', unanswered, 'error'),
    chat('reverted', 'Blue header', reverted),
    chat('empty', 'New chat'),
    chat('long-title', LONG_TITLE)
  ]
}
