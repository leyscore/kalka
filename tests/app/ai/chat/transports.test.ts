import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { createToolLoopTransport, offeredInToolset } from '@/app/ai/chat/transports'
import type { ThinkingLevel } from '@/app/ai/models/types'
import { createEditorStore } from '@/app/editor/session/create'

import { MOCK_USAGE } from '#tests/helpers/chat/usage'

function replyModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: 'text-start', id: 'reply' },
          { type: 'text-delta', id: 'reply', delta: 'Done' },
          { type: 'text-end', id: 'reply' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: undefined },
            usage: MOCK_USAGE
          }
        ]
      })
    })
  })
}

async function send(transport: ReturnType<typeof createToolLoopTransport>): Promise<void> {
  const stream = await transport.sendMessages({
    trigger: 'submit-message',
    chatId: 'thinking-level',
    messageId: undefined,
    abortSignal: undefined,
    messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }]
  })
  const reader = stream.getReader()
  try {
    while (!(await reader.read()).done);
  } finally {
    reader.releaseLock()
  }
}

test('each message uses the thinking level chosen when it is sent', async () => {
  const store = createEditorStore()
  const model = replyModel()
  let level: ThinkingLevel = 'high'
  try {
    const transport = createToolLoopTransport({
      store,
      providerID: 'anthropic',
      model,
      effectiveModelID: 'claude-test',
      maxOutputTokens: 100,
      thinkingLevel: () => level
    })
    await send(transport)
    level = 'off'
    await send(transport)
    level = 'default'
    await send(transport)
    expect(model.doStreamCalls.map((call) => call.reasoning)).toEqual(['high', 'none', undefined])
    // Prompt caching survives alongside the reasoning level.
    expect(model.doStreamCalls[0]?.providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } }
    })
  } finally {
    store.dispose()
  }
})

test('OpenRouter receives the level as its own reasoning option', async () => {
  const store = createEditorStore()
  const model = replyModel()
  try {
    const transport = createToolLoopTransport({
      store,
      providerID: 'openrouter',
      model,
      effectiveModelID: 'openai/gpt-test',
      maxOutputTokens: 100,
      thinkingLevel: () => 'minimal'
    })
    await send(transport)
    expect(model.doStreamCalls[0]?.providerOptions).toEqual({
      openrouter: { reasoning: { effort: 'minimal' } }
    })
  } finally {
    store.dispose()
  }
})

test('an agent with a narrow job is offered only what its toolset allows', () => {
  const reviewer = {
    readOnly: true,
    also: ['add_review_note'],
    never: ['get_comments']
  }
  // Without a toolset, Settings decides.
  expect(offeredInToolset('render', true, undefined)).toBe(true)
  expect(offeredInToolset('add_review_note', false, undefined)).toBe(false)
  // Read-only: tools that change the document are left out, reading tools stay.
  expect(offeredInToolset('render', true, reviewer)).toBe(false)
  expect(offeredInToolset('get_screenshot', true, reviewer)).toBe(true)
  // Named tools are offered even when Settings leaves them off, and `never` wins.
  expect(offeredInToolset('add_review_note', false, reviewer)).toBe(true)
  expect(offeredInToolset('get_comments', true, reviewer)).toBe(false)
  // A tool Settings turned off stays off.
  expect(offeredInToolset('get_node', false, reviewer)).toBe(false)
})
