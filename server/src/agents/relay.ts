import { DurableObject } from 'cloudflare:workers'
import * as v from 'valibot'

import { randomId } from '../crypto'
import type { Env } from '../env'

/**
 * One member's relay to the Kalka app on their computer. The app opens a WebSocket here while
 * remote agents are turned on; an agent's MCP request goes down that socket, the app replays it to
 * its own MCP server on the computer, and the answer comes back up. The server never runs a tool:
 * it only carries requests for the member it authenticated.
 *
 * Messages are JSON. A body longer than `PART_CHARS` travels in `part` messages after its head,
 * because a WebSocket message has a size limit.
 */

/** The agent a request comes from, as the member allowed it, so the app can say who is working. */
export interface RelayAgent {
  id: string
  name: string
}

/** What the relay forwards: the parts of an HTTP request the app's MCP server reads. */
export interface RelayRequest {
  method: string
  path: string
  headers: Record<string, string>
  body: string
  agent?: RelayAgent
}

export interface RelayResponse {
  status: number
  headers: Record<string, string>
  body: string
  /** The body is base64, for a binary file. */
  base64: boolean
}

const PART_CHARS = 256 * 1024
const MAX_BODY_CHARS = 48 * 1024 * 1024
const ANSWER_TIMEOUT_MS = 120_000

export const APP_OFFLINE_MESSAGE =
  'Kalka is not connected. Open Kalka on your computer and turn on Remote agents in Settings › MCP.'

const ResponseHead = v.object({
  type: v.literal('response'),
  id: v.string(),
  status: v.pipe(v.number(), v.integer(), v.minValue(100), v.maxValue(599)),
  headers: v.record(v.string(), v.string()),
  base64: v.optional(v.boolean(), false),
  body: v.optional(v.string()),
  parts: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)))
})
const Part = v.object({ type: v.literal('part'), id: v.string(), index: v.number(), data: v.string() })
const Message = v.pipe(v.string(), v.parseJson(), v.union([ResponseHead, Part]))

interface Pending {
  resolve: (response: RelayResponse) => void
  head?: v.InferOutput<typeof ResponseHead>
  parts: string[]
  received: number
  size: number
}

function failure(status: number, message: string): RelayResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: message }), base64: false }
}

/** Splits a long text into parts of at most `size` characters. */
export function partsOf(text: string, size = PART_CHARS): string[] {
  const parts: string[] = []
  for (let start = 0; start < text.length; start += size) parts.push(text.slice(start, start + size))
  return parts
}

export class AgentRelay extends DurableObject<Env> {
  private pending = new Map<string, Pending>()

  /** The app's socket. A newer connection replaces an older one: one computer answers. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    for (const old of this.ctx.getWebSockets()) old.close(4000, 'Another Kalka connected')
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  connected(): boolean {
    return this.ctx.getWebSockets().length > 0
  }

  /** Sends a request to the app and waits for its answer. */
  async forward(request: RelayRequest): Promise<RelayResponse> {
    const socket = this.ctx.getWebSockets()[0]
    if (!socket) return failure(503, APP_OFFLINE_MESSAGE)
    const id = randomId(16)
    const { body, ...rest } = request
    const parts = body.length > PART_CHARS ? partsOf(body) : null
    const answer = new Promise<RelayResponse>((resolve) => {
      this.pending.set(id, { resolve, parts: [], received: 0, size: 0 })
      setTimeout(() => {
        if (this.pending.delete(id)) resolve(failure(504, 'Kalka did not answer in time.'))
      }, ANSWER_TIMEOUT_MS)
    })
    try {
      socket.send(JSON.stringify({ type: 'request', id, ...rest, ...(parts ? { parts: parts.length } : { body }) }))
      parts?.forEach((data, index) => socket.send(JSON.stringify({ type: 'part', id, index, data })))
    } catch {
      this.pending.delete(id)
      return failure(503, APP_OFFLINE_MESSAGE)
    }
    return answer
  }

  override webSocketMessage(_socket: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== 'string') return
    const parsed = v.safeParse(Message, message)
    if (!parsed.success) return
    const msg = parsed.output
    const entry = this.pending.get(msg.id)
    if (!entry) return
    if (msg.type === 'response') {
      if (msg.parts === undefined) {
        this.settle(msg.id, entry, { status: msg.status, headers: msg.headers, body: msg.body ?? '', base64: msg.base64 })
        return
      }
      entry.head = msg
      entry.parts = new Array<string>(msg.parts)
    } else {
      if (!Number.isInteger(msg.index) || msg.index < 0 || msg.index >= entry.parts.length) return
      if (entry.parts[msg.index] === undefined) entry.received++
      entry.parts[msg.index] = msg.data
      entry.size += msg.data.length
      if (entry.size > MAX_BODY_CHARS) {
        this.settle(msg.id, entry, failure(502, 'Kalka sent an answer too large to relay.'))
        return
      }
    }
    const head = entry.head
    if (head && entry.received === entry.parts.length) {
      this.settle(msg.id, entry, { status: head.status, headers: head.headers, body: entry.parts.join(''), base64: head.base64 })
    }
  }

  override webSocketClose(socket: WebSocket, code: number): void {
    // The app went away: whatever it was answering will not come.
    for (const [id, entry] of this.pending) this.settle(id, entry, failure(503, APP_OFFLINE_MESSAGE))
    try {
      socket.close(code === 1005 ? 1000 : code, 'Closed')
    } catch {
      // Already closed.
    }
  }

  private settle(id: string, entry: Pending, response: RelayResponse): void {
    this.pending.delete(id)
    entry.resolve(response)
  }
}
