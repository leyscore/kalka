import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { UIMessage } from 'ai'

import { agentAccess, maxAgentSteps, reasoningDisplay, webAccess } from '@/app/ai/chat/preferences'
import { DEFAULT_AGENT_STEPS, resolveAgentStepLimit } from '@/app/ai/chat/step-limit'
import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'
import { didHitStepLimit } from '@/app/ai/tools'
import { aiToolOverrides } from '@/app/ai/tools/preferences'

import { openAgentDocument, type AgentDocument } from '#tests/helpers/chat/agent-document'
import { calls, readToEnd, says, scriptedModel, send } from '#tests/helpers/chat/scripted-model'

let document: AgentDocument
beforeEach(() => {
  document = openAgentDocument()
  aiToolOverrides.value = {}
})
afterEach(() => document.close())

/** The chat with a model, which stays the same from one message to the next. */
function chatWith(...script: Parameters<typeof scriptedModel>) {
  const model = scriptedModel(...script)
  const transport = createToolLoopTransport({
    store: document.store,
    model,
    providerID: 'openai',
    effectiveModelID: 'test',
    maxOutputTokens: 100,
    thinkingLevel: () => 'default'
  })
  return {
    requests: model.doStreamCalls,
    ask: async (asked: string | UIMessage[] = 'Hello') => readToEnd(await send(transport, asked))
  }
}

describe('each message offers the tools', () => {
  /** Which of these tools the model is offered with the next message. */
  function offers() {
    const { ask, requests } = chatWith(() => says('Done'))
    return async (tools: string[], asked?: UIMessage[]) => {
      await ask(asked)
      const offered = requests.at(-1)?.tools?.map(({ name }) => name) ?? []
      return tools.filter((tool) => offered.includes(tool))
    }
  }

  test('that are on in Settings by then', async () => {
    const offered = offers()
    const both = ['create_shape', 'get_components']
    expect(await offered(both)).toEqual(['get_components'])
    aiToolOverrides.value = { create_shape: true, get_components: false }
    expect(await offered(both)).toEqual(['create_shape'])
  })

  test('that the agent may use by then', async () => {
    const offered = offers()
    const some = ['find_nodes', 'create_shape', 'stock_photo']
    aiToolOverrides.value = { create_shape: true, stock_photo: true }
    expect(await offered(some)).toEqual(some)
    webAccess.value = 'off'
    expect(await offered(some)).toEqual(['find_nodes', 'create_shape'])
    webAccess.value = 'ask'
    agentAccess.value = 'read'
    expect(await offered(some)).toContain('find_nodes')
    expect(await offered(some)).not.toContain('create_shape')
  })

  test('without one that an earlier reply used, if it is off now', async () => {
    const answered: UIMessage = {
      id: 'before',
      role: 'assistant',
      parts: [
        {
          type: 'tool-get_current_page',
          toolCallId: 'call',
          state: 'output-available',
          input: {},
          output: { id: 'page' }
        }
      ]
    }
    const asked: UIMessage = { id: 'now', role: 'user', parts: [{ type: 'text', text: 'Go on' }] }
    expect(await offers()(['get_current_page'], [answered, asked])).toEqual([])
  })
})

describe('the steps of a reply', () => {
  test('stop at the limit there was when it was asked for', async () => {
    maxAgentSteps.value = 2
    const { ask, requests } = chatWith((nth) => {
      // The person changes the limit while the model works.
      maxAgentSteps.value = 1
      return [calls(`call-${nth}`, 'get_selection', {})]
    })
    await ask()
    expect(requests).toHaveLength(2)
    const results = requests[1].prompt.filter(({ role }) => role === 'tool')
    expect(JSON.stringify(results)).toContain('out of 2')
    maxAgentSteps.value = 100
    expect(didHitStepLimit(document.store)).toBe(true)

    maxAgentSteps.value = 1
    await ask()
    expect(requests).toHaveLength(3)
    expect(didHitStepLimit(document.store)).toBe(true)
  })

  test('are limited apart from how reasoning shows', () => {
    reasoningDisplay.value = 'expanded'
    for (const limit of [200, 1, 1000]) {
      maxAgentSteps.value = limit
      expect([maxAgentSteps.value, reasoningDisplay.value]).toEqual([limit, 'expanded'])
    }
  })

  test.each([undefined, null, '100', 0, -1, 1.5, 1001, Number.NaN, Infinity])(
    'are as many as usual if the saved limit is %p',
    (saved) => {
      expect(resolveAgentStepLimit(saved)).toBe(DEFAULT_AGENT_STEPS)
    }
  )
})
