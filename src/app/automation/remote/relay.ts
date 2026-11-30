import {
  createRequestAssembler,
  parseRelayMessage,
  responseMessages,
  type RelayRequest,
  type RelayResponse
} from './protocol'

/**
 * The app's end of the remote-agent relay: a WebSocket to the Kalka server that carries agents'
 * MCP requests here, where `forward` replays them to the local MCP server. It reconnects with a
 * growing delay, and stops when another Kalka (a window or a computer) takes the relay over or
 * the session is refused.
 */

export type RemoteRelayStatus =
  | 'off'
  | 'connecting'
  | 'connected'
  | 'retrying'
  | 'replaced'
  | 'signed-out'

/** The part of a WebSocket the relay uses, so tests can pass their own. */
export interface RelaySocket {
  send(data: string): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'open', listener: () => void): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  addEventListener(type: 'close', listener: (event: { code: number }) => void): void
}

export class RelaySignedOutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RelaySignedOutError'
  }
}

export interface RemoteRelayDependencies {
  /** A socket to the relay, with a fresh one-use ticket; throws `RelaySignedOutError` when refused. */
  open: () => Promise<RelaySocket>
  forward: (request: RelayRequest) => Promise<RelayResponse>
  onStatus: (status: RemoteRelayStatus) => void
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (timer: unknown) => void
}

/** Closed by the server because a newer connection replaced this one. */
export const RELAY_REPLACED_CODE = 4000
const FIRST_RETRY_MS = 1000
const LAST_RETRY_MS = 60_000

export function createRemoteRelay(dependencies: RemoteRelayDependencies) {
  const setTimer = dependencies.setTimer ?? ((run, ms) => setTimeout(run, ms))
  const clearTimer =
    dependencies.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>))
  let socket: RelaySocket | null = null
  let wanted = false
  let retryMs = FIRST_RETRY_MS
  let timer: unknown = null
  let generation = 0
  let status: RemoteRelayStatus = 'off'

  function report(next: RemoteRelayStatus) {
    status = next
    dependencies.onStatus(next)
  }

  function retry() {
    report('retrying')
    timer = setTimer(() => {
      timer = null
      void connect()
    }, retryMs)
    retryMs = Math.min(retryMs * 2, LAST_RETRY_MS)
  }

  async function answer(open: RelaySocket, request: RelayRequest) {
    let response: RelayResponse
    try {
      response = await dependencies.forward(request)
    } catch {
      response = {
        status: 502,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          error: 'Kalka could not reach its MCP server. Restart it in Settings › MCP.'
        }),
        base64: false
      }
    }
    if (socket !== open) return
    try {
      for (const message of responseMessages(request.id, response)) open.send(message)
    } catch (error) {
      // The socket closed meanwhile; the server answers the agent itself.
      console.warn('[Remote agents] Could not send an answer', error)
    }
  }

  async function connect() {
    if (!wanted || socket) return
    const mine = ++generation
    report('connecting')
    let open: RelaySocket
    try {
      open = await dependencies.open()
    } catch (error) {
      // A stop, or a newer connection, came while this one was opening.
      if (mine !== generation) return
      if (error instanceof RelaySignedOutError) {
        wanted = false
        report('signed-out')
        return
      }
      retry()
      return
    }
    if (mine !== generation) {
      open.close(1000, 'Turned off')
      return
    }
    socket = open
    const assembler = createRequestAssembler()
    open.addEventListener('open', () => {
      if (socket !== open) return
      retryMs = FIRST_RETRY_MS
      report('connected')
    })
    open.addEventListener('message', (event) => {
      if (socket !== open || typeof event.data !== 'string') return
      const message = parseRelayMessage(event.data)
      const request = message ? assembler.take(message) : null
      if (request) void answer(open, request)
    })
    open.addEventListener('close', (event) => {
      if (socket !== open) return
      socket = null
      assembler.clear()
      if (!wanted) return
      if (event.code === RELAY_REPLACED_CODE) report('replaced')
      else retry()
    })
  }

  return {
    get status() {
      return status
    },
    /** Connects, unless it is already connected or connecting. */
    start() {
      wanted = true
      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }
      retryMs = FIRST_RETRY_MS
      void connect()
    },
    stop() {
      wanted = false
      generation++
      if (timer !== null) clearTimer(timer)
      timer = null
      const open = socket
      socket = null
      open?.close(1000, 'Turned off')
      report('off')
    }
  }
}

export type RemoteRelay = ReturnType<typeof createRemoteRelay>
