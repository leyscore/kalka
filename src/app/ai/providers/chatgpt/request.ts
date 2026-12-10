import type { LanguageModelMiddleware } from 'ai'
import { omit } from 'es-toolkit'
import * as v from 'valibot'

import type { FetchFunction } from '@/app/http/types'

/** Request fields the Responses API refuses from a ChatGPT session. */
const UNSUPPORTED_FIELDS = [
  'background',
  'conversation',
  'max_output_tokens',
  'max_tool_calls',
  'metadata',
  'moderation',
  'multi_agent',
  'previous_response_id',
  'prompt',
  'prompt_cache_retention',
  'safety_identifier',
  'temperature',
  'top_logprobs',
  'top_p',
  'truncation',
  'user'
] as const

/** A ChatGPT session accepts function tools only inside a namespace. */
const TOOL_NAMESPACE = { name: 'kalka', description: 'Tools that read and edit the Kalka design.' }

const RequestJSON = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown()))

/**
 * Shapes a model call for a ChatGPT session: nothing stored at OpenAI, instructions sent as a
 * developer message rather than a system one, and every function tool in Kalka's namespace.
 */
export const chatGPTMiddleware: LanguageModelMiddleware = {
  transformParams: ({ params }) =>
    Promise.resolve({
      ...params,
      providerOptions: {
        ...params.providerOptions,
        openai: {
          ...params.providerOptions?.openai,
          store: false,
          systemMessageMode: 'developer'
        }
      },
      tools: params.tools?.map((tool) =>
        tool.type === 'function'
          ? {
              ...tool,
              providerOptions: {
                ...tool.providerOptions,
                openai: { ...tool.providerOptions?.openai, namespace: TOOL_NAMESPACE }
              }
            }
          : tool
      )
    })
}

/** The request body a ChatGPT session accepts: always streamed, never stored. */
export function chatGPTRequestBody(body: Record<string, unknown>): Record<string, unknown> {
  return { ...omit(body, UNSUPPORTED_FIELDS), stream: true, store: false }
}

const StreamEventJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    type: v.string(),
    response: v.optional(
      v.looseObject({
        error: v.optional(v.nullable(v.looseObject({ code: v.optional(v.nullable(v.string())) })))
      })
    )
  })
)

const USAGE_LIMIT_CODE = 'subscription_sharing_usage_limit_exceeded'

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

/**
 * The finished response from a streamed reply, as the answer a call that did not ask for a
 * stream expects. A reply that fails or never completes becomes an error response.
 */
export function chatGPTStreamResult(stream: string): Response {
  for (const block of stream.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
    if (!data) continue
    const event = v.safeParse(StreamEventJSON, data)
    if (!event.success || !event.output.response) continue
    if (event.output.type === 'response.completed') return json(event.output.response, 200)
    if (event.output.type === 'response.failed' || event.output.type === 'response.incomplete') {
      const error = event.output.response.error ?? { message: 'The reply did not complete' }
      return json({ error }, error.code === USAGE_LIMIT_CODE ? 429 : 502)
    }
  }
  return json({ error: { message: 'The reply ended before it completed' } }, 502)
}

/**
 * Sends requests with the session's access token and in the shape a ChatGPT session accepts. A
 * call that did not ask for a stream still gets one from OpenAI, read here to its end.
 */
export function createChatGPTFetch(
  accessToken: () => Promise<string>,
  fetchImpl: FetchFunction = fetch
): FetchFunction {
  return async (input, init) => {
    const headers = new Headers(init?.headers)
    headers.set('authorization', `Bearer ${await accessToken()}`)
    const parsed = typeof init?.body === 'string' ? v.safeParse(RequestJSON, init.body) : null
    if (!parsed?.success) return fetchImpl(input, { ...init, headers })
    const streamed = parsed.output.stream === true
    const response = await fetchImpl(input, {
      ...init,
      headers,
      body: JSON.stringify(chatGPTRequestBody(parsed.output))
    })
    if (streamed || !response.ok) return response
    return chatGPTStreamResult(await response.text())
  }
}
