import { DurableObject } from 'cloudflare:workers'
import * as v from 'valibot'

import { randomId } from '../crypto'
import type { Env } from '../env'

/**
 * One member's relay to the Kalka apps on their computers. An app opens a WebSocket here while
 * remote agents or phones are turned on; an agent's MCP request, or a phone's, goes down that
 * socket, the app answers it, and the answer comes back up. The server never runs a tool and
 * keeps nothing of what passes: it only carries requests for the member it authenticated.
 *
 * An app that names its device with its ticket keeps one socket per device; one that does not is
 * the device `''`, so the last of them to connect answers, as before devices had names.
 *
 * Messages are JSON. A body longer than `PART_CHARS` travels in `part` messages after its head,
 * because a WebSocket message has a size limit.
 */

/** The agent a request comes from, as the member allowed it, so the app can say who is working. */
export interface RelayAgent {
  id: string
  name: string
}

/** The computer an app runs on: `id` stays the same from one run to the next. */
export interface RelayDevice {
  id: string
  name: string
  platform: string
}

/** The phone a request comes from. `code` is shown on both screens when the app asks to allow it. */
export interface RelayPhone {
  id: string
  name: string
  code: string
}

/** What the relay forwards: the parts of an HTTP request the app's MCP server reads. */
export interface RelayRequest {
  method: string
  path: string
  headers: Record<string, string>
  body: string
  agent?: RelayAgent
  phone?: RelayPhone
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
/** Computers a member can have connected at once: the one connected first makes room. */
const MAX_DEVICES = 8
/** What phones may ask of one member's computers: requests a minute, and answers waited for at once. */
const PHONE_PER_MINUTE = 600
const PHONE_WAITING = 48
/** How a request's device reaches the relay. The route sets it, and drops one a client sent. */
export const DEVICE_HEADER = 'x-kalka-relay-device'

export const APP_OFFLINE_MESSAGE =
  'Kalka is not connected. Open Kalka on your computer and turn on Remote agents in Settings › MCP.'

export const DeviceShape = v.object({
  id: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{16,64}$/)),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80)),
  platform: v.fallback(v.pipe(v.string(), v.regex(/^[a-z]{1,16}$/)), 'other')
})
const Attachment = v.object({ id: v.string(), name: v.string(), platform: v.string(), at: v.number() })
type Attached = v.InferOutput<typeof Attachment>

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
  socket: WebSocket
  phone: boolean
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

function attached(socket: WebSocket): Attached {
  const kept = v.safeParse(Attachment, socket.deserializeAttachment())
  return kept.success ? kept.output : { id: '', name: '', platform: 'other', at: 0 }
}

export class AgentRelay extends DurableObject<Env> {
  private pending = new Map<string, Pending>()
  private phoneMinute = { start: 0, count: 0 }

  /** The open sockets, the last to connect first. */
  private open(): { socket: WebSocket; device: Attached }[] {
    return this.ctx
      .getWebSockets()
      .filter((socket) => socket.readyState === WebSocket.OPEN)
      .map((socket) => ({ socket, device: attached(socket) }))
      .sort((a, b) => b.device.at - a.device.at)
  }

  /** The app's socket. A newer connection from the same computer replaces the older one. */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    const named = v.safeParse(v.pipe(v.string(), v.parseJson(), DeviceShape), decodeURIComponent(request.headers.get(DEVICE_HEADER) ?? ''))
    const device = named.success ? named.output : { id: '', name: '', platform: 'other' }
    const others = this.open()
    const at = Math.max(Date.now(), (others[0]?.device.at ?? 0) + 1)
    const stay = others.filter((other) => other.device.id !== device.id)
    for (const old of others.filter((other) => other.device.id === device.id)) old.socket.close(4000, 'Another Kalka connected')
    for (const old of stay.slice(MAX_DEVICES - 1)) old.socket.close(4001, 'Too many computers are connected')
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    pair[1].serializeAttachment({ ...device, at } satisfies Attached)
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  connected(): boolean {
    return this.open().length > 0
  }

  /** The computers that are connected, the last to connect first. */
  devices(): RelayDevice[] {
    return this.open().map(({ device }) => ({ id: device.id, name: device.name, platform: device.platform }))
  }

  /**
   * Sends a request to an app and waits for its answer: the app on `deviceId`, else the last to
   * connect.
   */
  async forward(request: RelayRequest, deviceId?: string): Promise<RelayResponse> {
    const socket = this.open().find(({ device }) => deviceId === undefined || device.id === deviceId)?.socket
    if (!socket) return failure(503, APP_OFFLINE_MESSAGE)
    if (request.phone && !this.phoneMay()) return failure(429, 'Too many requests. Wait a moment.')
    const id = randomId(16)
    const { body, ...rest } = request
    const parts = body.length > PART_CHARS ? partsOf(body) : null
    const answer = new Promise<RelayResponse>((resolve) => {
      this.pending.set(id, { socket, phone: request.phone !== undefined, resolve, parts: [], received: 0, size: 0 })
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

  /** In memory: a relay that slept starts a new minute, which harms nobody. */
  private phoneMay(): boolean {
    const now = Date.now()
    if (now - this.phoneMinute.start >= 60_000) this.phoneMinute = { start: now, count: 0 }
    if (++this.phoneMinute.count > PHONE_PER_MINUTE) return false
    let waiting = 0
    for (const entry of this.pending.values()) if (entry.phone) waiting++
    return waiting < PHONE_WAITING
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== 'string') return
    const parsed = v.safeParse(Message, message)
    if (!parsed.success) return
    const msg = parsed.output
    const entry = this.pending.get(msg.id)
    // An app answers only what it was asked, not what another computer was.
    if (!entry || entry.socket !== socket) return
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
    for (const [id, entry] of this.pending) {
      if (entry.socket === socket) this.settle(id, entry, failure(503, APP_OFFLINE_MESSAGE))
    }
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
