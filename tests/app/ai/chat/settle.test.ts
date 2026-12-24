import { expect, test } from 'bun:test'

import type { UIMessage } from 'ai'
import { reactive, toRaw } from 'vue'

import { earlyEndOf } from '@/app/ai/chat/metadata'
import { settleMessage } from '@/app/ai/chat/settle'

function reply(parts: UIMessage['parts'], metadata?: unknown): UIMessage {
  return { id: 'reply', role: 'assistant', parts, metadata }
}

const call = (toolCallId: string, state: 'input-streaming' | 'input-available') =>
  state === 'input-streaming'
    ? ({ type: 'tool-create_shape', toolCallId, state, input: undefined } as const)
    : ({ type: 'tool-create_shape', toolCallId, state, input: { type: 'RECTANGLE' } } as const)

test('a stopped reply no longer reads as running, and says which calls changed the document', () => {
  const settled = settleMessage(
    reply([
      { type: 'reasoning', text: 'Planning', state: 'streaming' },
      { type: 'text', text: 'Drawing', state: 'streaming' },
      call('landed', 'input-available'),
      call('waiting', 'input-streaming')
    ]),
    { end: 'stopped', changed: (toolCallId) => toolCallId === 'landed' }
  )

  expect(settled.parts).toMatchObject([
    { type: 'reasoning', state: 'done' },
    { type: 'text', state: 'done' },
    {
      toolCallId: 'landed',
      state: 'output-error',
      errorText: expect.stringContaining('It changed the document')
    },
    {
      toolCallId: 'waiting',
      state: 'output-error',
      errorText: expect.stringContaining('did not change the document')
    }
  ])
  expect(earlyEndOf(settled)).toBe('stopped')
})

test('a reply that failed is marked cut off rather than stopped, keeping its metadata', () => {
  const settled = settleMessage(
    reply([{ type: 'reasoning', text: 'Planning', state: 'streaming' }], { reverted: true }),
    { end: 'cut-off' }
  )
  expect(settled.parts).toMatchObject([{ state: 'done' }])
  expect(settled.metadata).toEqual({ reverted: true, cutOff: true })
  expect(earlyEndOf(settled)).toBe('cut-off')
})

test('a reopened reply saved mid-call does not claim what the call did', () => {
  const settled = settleMessage(reply([call('saved', 'input-available')]))
  expect(earlyEndOf(settled)).toBe('cut-off')
  expect(settled.parts[0]).toMatchObject({
    state: 'output-error',
    errorText: expect.stringContaining('reported back')
  })
})

test('a finished reply is left as it is', () => {
  const finished = reply([
    { type: 'text', text: 'Done', state: 'done' },
    {
      type: 'tool-create_shape',
      toolCallId: 'done',
      state: 'output-available',
      input: { type: 'RECTANGLE' },
      output: { id: '0:1' }
    }
  ])
  expect(settleMessage(finished)).toBe(finished)
})

test('a reopened reply still says how it ended', () => {
  for (const metadata of [{ stopped: true }, { cutOff: true }]) {
    const saved = reply([{ type: 'text', text: 'Half', state: 'done' }], metadata)
    expect(settleMessage(saved)).toBe(saved)
  }
  const saved = reply([call('saved', 'input-available')], { stopped: true })
  expect(earlyEndOf(settleMessage(saved))).toBe('stopped')
})

test('a reply that failed before it wrote anything was not cut off', () => {
  const empty = reply([{ type: 'step-start' }])
  expect(settleMessage(empty, { end: 'cut-off' })).toBe(empty)
})

test("a reply settled from the chat's reactive state can still be saved", () => {
  const saved: { messages: UIMessage[] } = {
    messages: [
      reply([
        { type: 'reasoning', text: 'Planning', state: 'streaming' },
        call('c', 'input-available')
      ])
    ]
  }
  const chat = reactive<object>(saved) as typeof saved
  const [message] = chat.messages
  if (!message) throw new Error('No message')
  const settled = settleMessage(message, { end: 'stopped', changed: () => false })
  // Conversations are saved with `structuredClone`, which cannot copy Vue's proxies.
  expect(() => structuredClone(toRaw(settled))).not.toThrow()
})
