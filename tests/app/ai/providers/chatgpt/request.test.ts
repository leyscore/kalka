import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  chatGPTRequestBody,
  chatGPTStreamResult,
  createChatGPTFetch
} from '@/app/ai/providers/chatgpt/request'

import { fetchStub } from '#tests/helpers/fetch'

const Body = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

function events(...items: unknown[]): string {
  return items.map((item) => `data: ${JSON.stringify(item)}\n\n`).join('')
}

const COMPLETED = { type: 'response.completed', response: { id: 'resp_1', output: [] } }

describe('ChatGPT session requests', () => {
  test('always streams, never stores, and drops what a session refuses', () => {
    expect(
      chatGPTRequestBody({
        model: 'gpt-5',
        input: [],
        store: true,
        temperature: 0.2,
        max_output_tokens: 1,
        metadata: { a: 'b' }
      })
    ).toEqual({ model: 'gpt-5', input: [], store: false, stream: true })
  })

  test('returns the finished response of a stream', async () => {
    const response = chatGPTStreamResult(
      events({ type: 'response.created', response: { id: 'resp_1' } }, COMPLETED)
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(COMPLETED.response)
  })

  test('turns a failed or cut stream into an error', async () => {
    const limit = chatGPTStreamResult(
      events({
        type: 'response.failed',
        response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } }
      })
    )
    expect(limit.status).toBe(429)
    expect(await limit.json()).toMatchObject({
      error: { code: 'subscription_sharing_usage_limit_exceeded' }
    })
    expect(chatGPTStreamResult(events({ type: 'response.created' })).status).toBe(502)
  })

  test('sends the access token and reads a stream for a call that did not ask for one', async () => {
    let authorization: string | null = null
    let sent: Record<string, unknown> = {}
    const fetchImpl = fetchStub((_input, init) => {
      authorization = new Headers(init?.headers).get('authorization')
      sent = v.parse(Body, init?.body)
      return Promise.resolve(new Response(events(COMPLETED)))
    })
    const send = createChatGPTFetch(() => Promise.resolve('access-1'), fetchImpl)
    const response = await send('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { authorization: 'Bearer placeholder' },
      body: JSON.stringify({ model: 'gpt-5', input: [], max_output_tokens: 1 })
    })
    expect(authorization).toBe('Bearer access-1')
    expect(sent).toEqual({ model: 'gpt-5', input: [], store: false, stream: true })
    expect(await response.json()).toEqual(COMPLETED.response)
  })

  test('passes a requested stream through untouched', async () => {
    const fetchImpl = fetchStub(() => Promise.resolve(new Response(events(COMPLETED))))
    const send = createChatGPTFetch(() => Promise.resolve('access-1'), fetchImpl)
    const response = await send('https://api.openai.com/v1/responses', {
      method: 'POST',
      body: JSON.stringify({ model: 'gpt-5', input: [], stream: true })
    })
    expect(await response.text()).toBe(events(COMPLETED))
  })
})
