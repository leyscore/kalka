import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { simulateReadableStream, type UIMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { agentAccess, webAccess } from '@/app/ai/chat/preferences'
import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { createEditorStore } from '@/app/editor/session/create'

import { MOCK_USAGE } from '#tests/helpers/chat/usage'

test('a reused AI transport refreshes actual request tools for each message', async () => {
  const previous = aiToolOverrides.value
  const store = createEditorStore()
  const model = new MockLanguageModelV4({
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
  try {
    aiToolOverrides.value = {}
    const transport = createToolLoopTransport({
      store,
      providerID: 'openai',
      model,
      effectiveModelID: 'test',
      maxOutputTokens: 100,
      thinkingLevel: () => 'default'
    })
    async function send(history: UIMessage[] = []) {
      const stream = await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'tool-access',
        messageId: undefined,
        messages: [
          ...history,
          { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }
        ],
        abortSignal: undefined
      })
      const reader = stream.getReader()
      try {
        while (true) {
          const next = await reader.read()
          if (next.done) break
          expect(next.value.type).not.toBe('error')
        }
      } finally {
        reader.releaseLock()
      }
      return model.doStreamCalls.at(-1)?.tools?.map((tool) => tool.name) ?? []
    }
    expect(await send()).not.toContain('create_shape')
    aiToolOverrides.value = { create_shape: true, get_components: false }
    const updated = await send()
    expect(updated).toContain('create_shape')
    expect(updated).not.toContain('get_components')
    expect(model.doStreamCalls).toHaveLength(2)
    // Looking only keeps what changes the document from the model; a blocked web, what goes online.
    agentAccess.value = 'read'
    const looking = await send()
    expect(looking).toContain('find_nodes')
    expect(looking).not.toContain('create_shape')
    agentAccess.value = 'ask'
    aiToolOverrides.value = { create_shape: true, get_components: false, stock_photo: true }
    expect(await send()).toContain('stock_photo')
    webAccess.value = 'off'
    expect(await send()).not.toContain('stock_photo')
    // History remains valid even if an extended tool is now disabled.
    const next = await send([
      {
        id: 'previous-result',
        role: 'assistant',
        parts: [
          {
            type: 'tool-get_current_page',
            toolCallId: 'previous-call',
            state: 'output-available',
            input: {},
            output: { id: 'page', name: 'Page 1' }
          }
        ]
      }
    ])
    expect(next).not.toContain('get_current_page')
    expect(model.doStreamCalls).toHaveLength(6)
  } finally {
    aiToolOverrides.value = previous
    agentAccess.value = 'ask'
    webAccess.value = 'ask'
    store.dispose()
  }
})
