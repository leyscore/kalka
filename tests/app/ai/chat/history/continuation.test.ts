import { expect, test } from 'bun:test'

import type { UIMessage } from 'ai'

import { resumableTransport } from '@/app/ai/chat/history/continuation'

import { send } from '#tests/helpers/chat/scripted-model'

test('a conversation goes on without the calls that never ended, which stay in it', async () => {
  const call = { toolCallId: 'read', input: {} }
  const reply: UIMessage = {
    id: 'reply',
    role: 'assistant',
    parts: [
      { type: 'text', text: 'Let me see' },
      { ...call, type: 'tool-read', state: 'output-available', output: {} },
      { ...call, type: 'tool-edit', toolCallId: 'edit', state: 'input-available' }
    ]
  }
  const conversation = structuredClone([reply])
  const sent: UIMessage[][] = []
  const transport = resumableTransport({
    reconnectToStream: async () => null,
    async sendMessages({ messages }) {
      sent.push(messages)
      return new ReadableStream()
    }
  })
  await send(transport, conversation)
  expect(sent).toEqual([[{ ...reply, parts: reply.parts.slice(0, 2) }]])
  expect(conversation).toEqual([reply])
})
