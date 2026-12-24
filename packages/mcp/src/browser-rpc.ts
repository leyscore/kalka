import { randomUUID } from 'node:crypto'

import * as v from 'valibot'
import type { WebSocket } from 'ws'

import { APP_NOT_CONNECTED_MESSAGE } from '#mcp/app-status'
import { isAuthorized } from '#mcp/auth'
import { errorMessage, isJSONObject, type RPCJSONObject } from '#mcp/json'
import { rpcTimeoutMs } from '#mcp/rpc-timeout'

const APP_WAIT_TIMEOUT_MS = 10_000
const SHUTTING_DOWN = 'Server shutting down'

/** Any JSON object. What it must hold depends on its `type`, checked by the schemas below. */
const Message = v.pipe(v.string(), v.parseJson(), v.custom<RPCJSONObject>(isJSONObject))

const Handshake = v.looseObject({ token: v.optional(v.nullable(v.string())) })

const callId = v.pipe(v.string(), v.nonEmpty())
const Call = v.looseObject({ type: v.literal('request'), id: callId })
const Answer = v.looseObject({
  type: v.literal('response'),
  id: callId,
  ok: v.optional(v.boolean()),
  error: v.optional(v.string())
})

interface BrowserRPCBridgeOptions {
  /** How long a call waits for the app to attach before it fails. */
  appWaitTimeoutMs?: number
  /** What a socket must show before it may call; `null` lets every one in. */
  authToken: string | null
  /** Called when the app attaches or leaves. */
  onConnectionChange: () => void
}

/** One socket, as its owner tells the bridge about it. */
export interface BridgeClient {
  /** Takes a message of the socket. */
  receive: (data: string) => void
  /** Says that the socket has closed. */
  leave: () => void
}

type ConnectionListener = (connected: boolean) => void

export type BrowserRPCBridge = ReturnType<typeof createBrowserRPCBridge>

/** Promises that others settle, each on its own clock, all of which can be given up at once. */
function createWaitingRoom<Key, Result>() {
  type Visit = { resolve: (result: Result) => void; reject: (reason: unknown) => void }
  const waiting = new Map<Key, Visit>()
  return {
    wait(key: Key, timeoutMs: number, late: string): Promise<Result> {
      let timer: ReturnType<typeof setTimeout> | undefined
      const visit = new Promise<Result>((resolve, reject) => {
        waiting.set(key, { resolve, reject })
        timer = setTimeout(() => reject(new Error(late)), timeoutMs)
      })
      return visit.finally(() => {
        clearTimeout(timer)
        waiting.delete(key)
      })
    },
    get: (key: Key) => waiting.get(key),
    admitAll(result: Result) {
      for (const visit of waiting.values()) visit.resolve(result)
    },
    refuseAll(reason: string) {
      for (const visit of waiting.values()) visit.reject(new Error(reason))
    }
  }
}

function send(ws: WebSocket, message: RPCJSONObject) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message))
}

/** A message without what addresses it. */
function contentOf({ type: _type, id: _id, ...content }: RPCJSONObject): RPCJSONObject {
  return content
}

/**
 * The server's side of its WebSocket connections. One of them is the app, the last to register;
 * calls go to it and come back by ID. The others are clients whose own calls are passed on to the
 * app. Whoever accepts sockets passes them to `connect`.
 */
export function createBrowserRPCBridge({
  authToken,
  onConnectionChange,
  appWaitTimeoutMs = APP_WAIT_TIMEOUT_MS
}: BrowserRPCBridgeOptions) {
  const clients = new Set<WebSocket>()
  /** Clients that have shown the token. The others may only introduce themselves. */
  const trusted = new WeakSet<WebSocket>()
  const listeners = new Set<ConnectionListener>()
  const calls = createWaitingRoom<string, RPCJSONObject>()
  const arrivals = createWaitingRoom<symbol, true>()
  let app: WebSocket | null = null
  let closed = false

  const isConnected = () => app !== null
  const openApp = () => (app?.readyState === app?.OPEN ? app : null)

  function connectionChanged() {
    onConnectionChange()
    for (const listener of listeners) listener(isConnected())
  }

  /** Tells `listener` the state now and at each change, until the function it returns is called. */
  function subscribeConnectionChange(listener: ConnectionListener): () => void {
    listeners.add(listener)
    listener(isConnected())
    return () => listeners.delete(listener)
  }

  async function sendRPC(body: RPCJSONObject): Promise<unknown> {
    if (closed) throw new Error(SHUTTING_DOWN)
    if (!openApp()) await arrivals.wait(Symbol('call'), appWaitTimeoutMs, APP_NOT_CONNECTED_MESSAGE)
    const target = openApp()
    if (!target) throw new Error(APP_NOT_CONNECTED_MESSAGE)

    const id = randomUUID()
    const timeout = rpcTimeoutMs(body)
    const answer = calls.wait(id, timeout, `RPC timeout (${Math.round(timeout / 1000)}s)`)
    try {
      target.send(JSON.stringify({ ...body, type: 'request', id }))
    } catch (error) {
      calls.get(id)?.reject(error)
    }
    return answer
  }

  async function passOn(client: WebSocket, call: RPCJSONObject) {
    const reply = { type: 'response', id: call.id }
    try {
      const result = await sendRPC(contentOf(call))
      send(client, { ...(isJSONObject(result) ? result : { result }), ...reply, ok: true })
    } catch (error) {
      send(client, { ...reply, ok: false, error: errorMessage(error) })
    }
  }

  /**
   * Asks a client to register if it is the app. The prompt says nothing of the token, because any
   * program on this computer can open a TCP connection; the app knows it from its own settings.
   */
  const invite = (client: WebSocket) => send(client, { type: 'register', token: null })

  function attachApp(ws: WebSocket) {
    const previous = app
    app = ws
    if (previous && previous !== ws) {
      calls.refuseAll('Browser reconnected')
      if (previous.readyState === previous.OPEN) previous.close()
    }
    arrivals.admitAll(true)
    connectionChanged()
    for (const client of clients) invite(client)
  }

  /** `register` makes the client the app; `auth` only lets it make calls, as a stdio bridge does. */
  function introduce(ws: WebSocket, message: RPCJSONObject) {
    const { success, output } = v.safeParse(Handshake, message)
    if (success && output.token === undefined) return
    if (!success || !isAuthorized(output.token ?? null, authToken)) {
      ws.close()
      return
    }
    trusted.add(ws)
    if (message.type === 'register') attachApp(ws)
  }

  function settleCall(answer: v.InferOutput<typeof Answer>) {
    const call = calls.get(answer.id)
    if (answer.ok === false) call?.reject(new Error(answer.error ?? 'RPC failed'))
    else call?.resolve(contentOf(answer))
  }

  function receive(ws: WebSocket, data: string) {
    if (closed) return
    const { success, output: message, issues } = v.safeParse(Message, data)
    if (!success) {
      if (issues.some(({ type }) => type === 'parse_json')) {
        console.warn('Malformed automation message:', v.summarize(issues))
      } else ws.close()
      return
    }
    if (message.type === 'auth' || message.type === 'register') {
      introduce(ws, message)
      return
    }
    // The HTTP routes ask for the token; a socket must not be a way around it.
    if (!trusted.has(ws)) {
      ws.close()
      return
    }
    if (v.is(Call, message)) void passOn(ws, message)
    // Only the app's answers count: another client could guess at an ID.
    else if (ws === app && v.is(Answer, message)) settleCall(message)
  }

  /** Greets a new socket; the caller passes on what it says and when it closes. */
  function connect(ws: WebSocket): BridgeClient {
    if (!closed) {
      clients.add(ws)
      invite(ws)
    }
    return { receive: (data) => receive(ws, data), leave: () => leave(ws) }
  }

  function leave(ws: WebSocket) {
    clients.delete(ws)
    if (app !== ws) return
    app = null
    calls.refuseAll('Browser disconnected')
    // Calls still waiting for an app go on waiting: this one may be back in a moment.
    connectionChanged()
  }

  function close() {
    closed = true
    app = null
    clients.clear()
    listeners.clear()
    calls.refuseAll(SHUTTING_DOWN)
    arrivals.refuseAll(SHUTTING_DOWN)
  }

  return { connect, sendRPC, isConnected, subscribeConnectionChange, close }
}
