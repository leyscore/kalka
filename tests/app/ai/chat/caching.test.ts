import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'
import { modelProviderAdapter } from '@/app/ai/providers/registry'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { clearUsage, usageRows } from '@/app/usage/ledger'

import { openAgentDocument, type AgentDocument } from '#tests/helpers/chat/agent-document'
import { readToEnd, send } from '#tests/helpers/chat/scripted-model'
import { fetchStub } from '#tests/helpers/fetch'

let document: AgentDocument
beforeEach(() => {
  document = openAgentDocument()
  aiToolOverrides.value = { create_shape: true }
  clearUsage()
})
afterEach(() => {
  document.close()
  clearUsage()
})

type Sent = Record<string, unknown> & { messages: unknown[] }

const DRAW = { type: 'RECTANGLE', x: 0, y: 0, width: 10, height: 10 }

/** One streamed answer: the call to a tool, or the last words. */
function answer(step: number, usage: object): Response {
  const call = {
    index: 0,
    id: `call-${step}`,
    type: 'function',
    function: { name: 'create_shape', arguments: JSON.stringify(DRAW) }
  }
  const ends = step === 2
  const chunk = (choice: object, more: object = {}) => ({
    id: 'answer',
    object: 'chat.completion.chunk',
    created: 0,
    model: 'claude',
    choices: [{ index: 0, ...choice }],
    ...more
  })
  const chunks = [
    chunk({
      delta: { role: 'assistant', ...(ends ? { content: 'Done' } : { tool_calls: [call] }) },
      finish_reason: null
    }),
    chunk({ delta: {}, finish_reason: ends ? 'stop' : 'tool_calls' }, { usage })
  ]
  const events = [...chunks.map((each) => JSON.stringify(each)), '[DONE]']
  return new Response(events.map((data) => `data: ${data}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' }
  })
}

/**
 * OpenRouter in front of Claude: it keeps a request only when asked, and finds again one that
 * begins the next, tools and messages alike. A token is a character here.
 */
function openRouter() {
  const requests: Sent[] = []
  const kept: string[] = []
  const request = fetchStub(async (_, init) => {
    const body: Sent = JSON.parse(String(init?.body))
    const start = JSON.stringify(body.tools)
    const prompt = start + body.messages.map((message) => JSON.stringify(message)).join('')
    const read = Math.max(
      0,
      ...kept.filter((each) => prompt.startsWith(each)).map((each) => each.length)
    )
    if (body.cache_control) kept.push(prompt)
    requests.push(body)
    return answer(requests.length - 1, {
      prompt_tokens: prompt.length,
      completion_tokens: 1,
      total_tokens: prompt.length + 1,
      prompt_tokens_details: {
        cached_tokens: read,
        cache_write_tokens: body.cache_control ? prompt.length - read : 0
      }
    })
  })
  return { request, requests }
}

/** Has a model of OpenRouter draw twice and conclude, three requests in all. */
async function drawTwice(modelID: string) {
  const { request, requests } = openRouter()
  const config = {
    providerID: 'openrouter' as const,
    modelID,
    apiKey: 'a-key',
    customModelID: '',
    customBaseURL: '',
    customAPIType: 'completions' as const
  }
  const transport = createToolLoopTransport({
    store: document.store,
    model: modelProviderAdapter('openrouter').create(config, { fetch: request }),
    providerID: 'openrouter',
    effectiveModelID: modelID,
    maxOutputTokens: 100,
    thinkingLevel: () => 'high',
    diagnosticContext: { sessionId: 'conversation' }
  })
  await readToEnd(await send(transport, 'Draw two rectangles'))
  return requests
}

describe('a conversation with a model of OpenRouter', () => {
  test.each(['anthropic/claude-sonnet-5.6', '~anthropic/claude-sonnet-latest'])(
    'is read from the cache at every step after the first, and counted so: %s',
    async (modelID) => {
      const requests = await drawTwice(modelID)
      expect(requests).toHaveLength(3)
      const [{ cacheRead, cacheWrite, input }] = usageRows.value
      expect(cacheRead / input).toBeGreaterThan(0.6)
      // Nothing is paid in full: what was not read was kept for the next step.
      expect(cacheRead + cacheWrite).toBe(input)
    }
  )

  test('stays on one host, and keeps its thinking level', async () => {
    for (const request of await drawTwice('anthropic/claude-sonnet-5.6'))
      expect(request).toMatchObject({ session_id: 'conversation', reasoning: { effort: 'high' } })
  })

  test('asks for no cache from a model that keeps one by itself', async () => {
    for (const request of await drawTwice('openai/gpt-5.6'))
      expect(request).not.toHaveProperty('cache_control')
  })
})
