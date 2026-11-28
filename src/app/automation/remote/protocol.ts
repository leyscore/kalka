import * as v from 'valibot'

/**
 * The messages the Kalka server's relay and this app exchange on the relay WebSocket
 * (`server/src/agents/relay.ts`). Bodies longer than a part travel in `part` messages after the
 * head, because a WebSocket message has a size limit.
 */

export const RELAY_PART_CHARS = 256 * 1024
/** The largest request body the app reassembles, as the server caps what it sends. */
export const RELAY_MAX_REQUEST_CHARS = 8 * 1024 * 1024

/** The paths an agent may reach on the local MCP server: the MCP endpoint and returned files. */
export const RELAY_PATH = /^\/mcp$|^\/assets\/[a-f0-9]{32}\.[a-z0-9]{2,5}$/

const RequestHead = v.object({
  type: v.literal('request'),
  id: v.pipe(v.string(), v.maxLength(64)),
  method: v.picklist(['GET', 'POST', 'DELETE']),
  path: v.pipe(v.string(), v.regex(RELAY_PATH)),
  headers: v.record(v.string(), v.string()),
  body: v.optional(v.string()),
  parts: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(64)))
})
const Part = v.object({
  type: v.literal('part'),
  id: v.pipe(v.string(), v.maxLength(64)),
  index: v.pipe(v.number(), v.integer(), v.minValue(0)),
  data: v.string()
})
const Message = v.pipe(v.string(), v.parseJson(), v.union([RequestHead, Part]))

export type RelayRequestHead = v.InferOutput<typeof RequestHead>

export interface RelayRequest {
  id: string
  method: RelayRequestHead['method']
  path: string
  headers: Record<string, string>
  body: string
}

export interface RelayResponse {
  status: number
  headers: Record<string, string>
  body: string
  /** The body is base64, for a binary file. */
  base64: boolean
}

export type RelayMessage = v.InferOutput<typeof RequestHead> | v.InferOutput<typeof Part>

/** A message from the relay, or null for anything else. */
export function parseRelayMessage(text: string): RelayMessage | null {
  const parsed = v.safeParse(Message, text)
  return parsed.success ? parsed.output : null
}

/** Splits a long text into parts of at most `size` characters. */
export function relayParts(text: string, size = RELAY_PART_CHARS): string[] {
  const parts: string[] = []
  for (let start = 0; start < text.length; start += size)
    parts.push(text.slice(start, start + size))
  return parts
}

/** The messages that carry one answer: a head, then its parts when the body is long. */
export function responseMessages(id: string, response: RelayResponse): string[] {
  const head = {
    type: 'response',
    id,
    status: response.status,
    headers: response.headers,
    base64: response.base64
  }
  if (response.body.length <= RELAY_PART_CHARS)
    return [JSON.stringify({ ...head, body: response.body })]
  const parts = relayParts(response.body)
  return [
    JSON.stringify({ ...head, parts: parts.length }),
    ...parts.map((data, index) => JSON.stringify({ type: 'part', id, index, data }))
  ]
}

/** Puts back together the requests whose bodies came in parts. */
export function createRequestAssembler() {
  const waiting = new Map<
    string,
    { head: RelayRequestHead; parts: (string | undefined)[]; received: number; size: number }
  >()
  return {
    /** The whole request once its last part arrived; null while parts are missing or it was dropped. */
    take(message: RelayMessage): RelayRequest | null {
      if (message.type === 'request') {
        const { id, method, path, headers } = message
        if (message.parts === undefined)
          return { id, method, path, headers, body: message.body ?? '' }
        waiting.set(id, {
          head: message,
          parts: Array.from({ length: message.parts }, () => undefined),
          received: 0,
          size: 0
        })
        return null
      }
      const entry = waiting.get(message.id)
      if (!entry || message.index >= entry.parts.length) return null
      if (entry.parts[message.index] === undefined) entry.received++
      entry.parts[message.index] = message.data
      entry.size += message.data.length
      if (entry.size > RELAY_MAX_REQUEST_CHARS) {
        waiting.delete(message.id)
        return null
      }
      if (entry.received < entry.parts.length) return null
      waiting.delete(message.id)
      const { id, method, path, headers } = entry.head
      return { id, method, path, headers, body: entry.parts.join('') }
    },
    clear() {
      waiting.clear()
    }
  }
}

const LOCAL_ASSET =
  /http:\/\/(?:127\.0\.0\.1|localhost):\d+\/assets\/([a-f0-9]{32}\.[a-z0-9]{2,5})/g

/**
 * Points the local MCP server's file links (screenshots, exports) at the Kalka server, which
 * fetches them through the relay: an agent elsewhere cannot open this computer's loopback address.
 */
export function rewriteAssetLinks(text: string, serverURL: string, userId: string): string {
  return text.replace(
    LOCAL_ASSET,
    (_link, file: string) => `${serverURL}/agents/assets/${encodeURIComponent(userId)}/${file}`
  )
}

const InitializeRequest = v.pipe(
  v.string(),
  v.parseJson(),
  v.looseObject({
    method: v.literal('initialize'),
    params: v.looseObject({ capabilities: v.optional(v.record(v.string(), v.unknown())) })
  })
)

/**
 * An agent's `initialize` without the capabilities that let a tool ask it something mid-call
 * (elicitation, sampling): the relay answers each request once, whole, so a question sent on the
 * open response would never reach the agent. Tools then keep the behavior they have without asking.
 */
export function withoutServerRequests(body: string): string {
  const parsed = v.safeParse(InitializeRequest, body)
  if (!parsed.success) return body
  const {
    elicitation: _elicitation,
    sampling: _sampling,
    ...capabilities
  } = parsed.output.params.capabilities ?? {}
  return JSON.stringify({ ...parsed.output, params: { ...parsed.output.params, capabilities } })
}
