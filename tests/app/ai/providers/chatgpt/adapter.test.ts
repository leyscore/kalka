import { describe, expect, test } from 'bun:test'

import { generateText, jsonSchema, tool } from 'ai'
import * as v from 'valibot'

import { serializeChatGPTSession } from '@/app/ai/providers/chatgpt/oauth'
import { modelProviderAdapter } from '@/app/ai/providers/registry'

import { fetchStub } from '#tests/helpers/fetch'

const Body = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

const SESSION = serializeChatGPTSession({
  clientId: 'client-1',
  accessToken: 'stored-access',
  refreshToken: 'refresh-1',
  expiresAt: 1_800_000_000_000,
  account: { id: 'user-1', email: 'person@example.com' }
})

describe('OpenAI with a ChatGPT session', () => {
  test('sends a model call in the shape a session accepts', async () => {
    let url = ''
    let authorization: string | null = null
    let sent: Record<string, unknown> = {}
    const model = modelProviderAdapter('openai').create(
      {
        providerID: 'openai',
        apiKey: SESSION,
        accessToken: () => Promise.resolve('fresh-access'),
        modelID: 'gpt-5',
        customModelID: '',
        customBaseURL: '',
        customAPIType: 'completions'
      },
      {
        fetch: fetchStub((input, init) => {
          url = String(input)
          authorization = new Headers(init?.headers).get('authorization')
          sent = v.parse(Body, init?.body)
          return Promise.resolve(new Response('', { status: 500 }))
        })
      }
    )
    await generateText({
      model,
      system: 'Design well.',
      prompt: 'Hello',
      maxRetries: 0,
      maxOutputTokens: 1,
      temperature: 0.2,
      tools: {
        ping: tool({
          description: 'Ping',
          inputSchema: jsonSchema({ type: 'object', properties: {} })
        })
      }
    }).catch(() => undefined)

    expect(url).toBe('https://api.openai.com/v1/responses')
    expect(authorization).toBe('Bearer fresh-access')
    expect(sent).toMatchObject({ model: 'gpt-5', store: false, stream: true })
    expect(sent).not.toHaveProperty('temperature')
    expect(sent).not.toHaveProperty('max_output_tokens')
    expect(JSON.stringify(sent.input)).not.toContain('"role":"system"')
    expect(sent.tools).toMatchObject([
      { type: 'namespace', name: 'kalka', tools: [{ type: 'function', name: 'ping' }] }
    ])
  })
})
