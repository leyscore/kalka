import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { AI_PROVIDERS } from '@kalka/core/constants'

import { testProviderConnection } from '@/app/ai/chat/connection-test'
import { resolveLanguageModelID } from '@/app/ai/chat/model'
import { reasoningCallSettings } from '@/app/ai/chat/reasoning'
import type { ThinkingLevel } from '@/app/ai/models/types'
import { compatibleBaseURL } from '@/app/ai/providers/compatible'
import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { modelProviderAdapter } from '@/app/ai/providers/registry'
import type { ModelConfig } from '@/app/ai/providers/types'

import { fetchStub } from '#tests/helpers/fetch'

type DirectProvider = Parameters<typeof modelProviderAdapter>[0]

const using = (
  providerID: DirectProvider,
  modelID: string,
  more: Partial<ModelConfig> = {}
): ModelConfig => ({
  providerID,
  modelID,
  apiKey: 'a-key',
  customModelID: '',
  customBaseURL: '',
  customAPIType: 'completions',
  ...more
})

/** A server of your own on the network, that needs no key. */
const OWN_SERVER = using('openai-compatible', '', {
  customModelID: 'qwen3-coder',
  apiKey: '',
  customBaseURL: 'http://192.168.1.20:1234'
})

/** What is sent to the provider to say hello. */
async function requestOf(config: ModelConfig, level: ThinkingLevel = 'default') {
  let sent: { url: string; init: RequestInit } | undefined
  const model = modelProviderAdapter(config.providerID).create(config, {
    fetch: fetchStub(async (input, init = {}) => {
      sent = { url: String(input), init }
      throw new Error('That was all we wanted to know')
    })
  })
  if (typeof model === 'string') throw new Error('This model is only a name')
  const prompt = [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'Hello' }] }]
  const { reasoning } = reasoningCallSettings(config.providerID, level)
  const call = { prompt, maxOutputTokens: 16_384, reasoning }
  await Promise.resolve(model.doGenerate(call)).catch(() => null)
  if (!sent) throw new Error('Nothing was sent')
  const { url, init } = sent
  const body: unknown = JSON.parse(String(init.body))
  return { url, body, headers: new Headers(init.headers), credentials: init.credentials }
}

afterEach(() => {
  kalkaCloudAI.value = null
})

test('a model of OpenRouter is the one in the list, or the one typed', () => {
  const listed = 'anthropic/claude-sonnet'
  const asked = (customModelID: string) =>
    resolveLanguageModelID({ providerID: 'openrouter', modelID: listed, customModelID })
  expect(asked('')).toBe(listed)
  expect(asked('  meta-llama/llama-3.3  ')).toBe('meta-llama/llama-3.3')
})

test.each(['claude-opus-5-6', 'claude-sonnet-5-6'])(
  '%s, which always thinks, thinks as little as it can when thinking is off',
  async (modelID) => {
    const { body } = await requestOf(using('anthropic', modelID), 'off')
    expect(body).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'low' } })
  }
)

test('every provider of models can be asked, and agents are not such', () => {
  for (const { id } of AI_PROVIDERS)
    if (id !== 'harness:pi') expect(modelProviderAdapter(id).create).toBeFunction()
  for (const agent of ['harness:pi', 'acp:claude-code'] as const)
    expect(() => modelProviderAdapter(agent)).toThrow('Harness agents')
})

describe('a request goes', () => {
  test('to MiniMax as OpenAI would have it, for its latest model', async () => {
    const minimax = AI_PROVIDERS.find(({ id }) => id === 'minimax')
    expect(minimax).toMatchObject({ defaultModel: 'MiniMax-M3' })
    expect(minimax?.models[0].id).toBe('MiniMax-M3')
    expect(await requestOf(using('minimax', 'MiniMax-M3'))).toMatchObject({
      url: 'https://api.minimax.io/v1/chat/completions',
      body: { model: 'MiniMax-M3' }
    })
  })

  test('to Anthropic with its leave to be read by a page', async () => {
    // Without it Anthropic allows no page to read the answer, and the web app fails unexplained.
    const { headers } = await requestOf(using('anthropic', 'claude-sonnet'))
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe('true')
  })

  test('to the workspace in Kalka Cloud as the person signed in, with no key', async () => {
    const config = using('kalka', 'anthropic/claude-sonnet', { apiKey: '' })
    expect(() => modelProviderAdapter('kalka').create(config, {})).toThrow('Kalka AI')
    kalkaCloudAI.value = {
      origin: 'https://cloud.test',
      workspaceId: 'workspace',
      models: [config.modelID]
    }
    const { headers, ...request } = await requestOf(config)
    expect(request).toMatchObject({
      url: 'https://cloud.test/api/cloud/workspaces/workspace/ai/chat/completions',
      credentials: 'same-origin',
      body: { usage: { include: true } }
    })
    expect(headers.get('X-Kalka-App')).toBe('1')
    expect(headers.has('Authorization')).toBe(false)
  })
})

describe('a server of your own', () => {
  test.each([
    ['http://localhost:1234', 'http://localhost:1234/v1'],
    [' http://localhost:1234/ ', 'http://localhost:1234/v1'],
    ['http://localhost:1234/v1/', 'http://localhost:1234/v1'],
    ['http://localhost:8080/api', 'http://localhost:8080/api'],
    ['https://api.groq.com/openai/v1', 'https://api.groq.com/openai/v1']
  ])('at %s is asked at %s', (typed, asked) => {
    expect(compatibleBaseURL(typed)).toBe(asked)
  })

  test('gets the key only if there is one', async () => {
    const { headers, ...request } = await requestOf(OWN_SERVER)
    expect(request).toMatchObject({
      url: 'http://192.168.1.20:1234/v1/chat/completions',
      body: { model: 'qwen3-coder', max_tokens: 16_384 }
    })
    expect(headers.has('Authorization')).toBe(false)
    const locked = await requestOf({ ...OWN_SERVER, apiKey: 'own-key' })
    expect(locked.headers.get('Authorization')).toBe('Bearer own-key')
  })

  test('is tested without a key, which OpenAI itself is not', async () => {
    const answer = {
      id: 'answer',
      object: 'chat.completion',
      created: 0,
      model: 'qwen3-coder',
      choices: [
        { index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'length' }
      ],
      usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 }
    }
    const web = spyOn(globalThis, 'fetch').mockImplementation(
      fetchStub(async () => Response.json(answer))
    )
    try {
      expect(await testProviderConnection(OWN_SERVER)).toEqual({ ok: true })
      expect(await testProviderConnection({ ...OWN_SERVER, providerID: 'openai' })).toEqual({
        ok: false,
        reason: 'missing-api-key'
      })
      expect(web.mock.calls.map(([url]) => String(url))).toEqual([
        'http://192.168.1.20:1234/v1/chat/completions'
      ])
    } finally {
      web.mockRestore()
    }
  })
})
