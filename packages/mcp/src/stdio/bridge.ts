import { APP_NOT_RUNNING_MESSAGE } from '#mcp/app-status'
import { isJSONObject, type RPCJSONObject } from '#mcp/json'
import { rpcTimeoutMs } from '#mcp/rpc-timeout'
import {
  askServer,
  type ServerAddress,
  type ServerAnswer,
  type ServerRoute
} from '#mcp/stdio/request'
import { readDiscoveryFile, type DiscoveryInfo } from '#mcp/transport/discovery'
import { getSocketPath, platformHasUnixSockets } from '#mcp/transport/paths'

/** What a call may take beyond the app's own time: 10 s for an app to attach, and 5 s of margin. */
const CALL_MARGIN_MS = 15_000
/** Silence is noticed this long before the call runs out, to say that the server is gone. */
const SILENCE_MARGIN_MS = 5_000
/** A live server answers at once; waiting longer only delays telling the agent Kalka is closed. */
const HEALTH_TIMEOUT_MS = 5_000

const UNAUTHORIZED = 401
const UNAUTHORIZED_MESSAGE = 'Unauthorized: check KALKA_MCP_AUTH_TOKEN'

/** What the bridge tells its owner. */
interface StdioRPCBridgeEvents {
  /** Called with each discovery file read, so the tool list can follow the app's settings. */
  onDiscovery?: (info: DiscoveryInfo) => void
  /** Called the first time the app is there, then each time it is there again. */
  onReady?: () => void
  onReconnect?: () => void
}

interface StdioRPCBridgeOptions extends StdioRPCBridgeEvents {
  reconnectDelayMs?: number
  /** The token to use, `null` for none. Left out, it comes from the discovery file. */
  authToken?: string | null
  /** Stay with this socket, whatever the discovery file says. */
  socketPath?: string | null
}

type ServerHealth = 'app' | 'no_app' | 'refused' | 'unreachable'

async function probe(route: ServerRoute): Promise<ServerHealth> {
  try {
    const { status, data } = await askServer(route, {
      method: 'GET',
      path: '/health?tools=0',
      silenceMs: HEALTH_TIMEOUT_MS
    })
    if (status === UNAUTHORIZED) return 'refused'
    if (status !== 200 || !isJSONObject(data)) return 'unreachable'
    if (data.status === 'ok') return 'app'
    return data.status === 'no_app' ? 'no_app' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}

/** The result in the server's answer, or the error it reports. */
function resultOf({ status, data }: ServerAnswer): unknown {
  if (status < 400) return data
  const reported = isJSONObject(data) && typeof data.error === 'string' ? data.error : undefined
  throw new Error(reported ?? `RPC failed with status ${status}`)
}

/**
 * Carries calls from a stdio client to the running server, over its socket or its TCP port. It keeps
 * looking for a server while there is none, and finds a restarted one by the discovery file, which
 * then names a new token and maybe another address.
 */
export function createStdioRPCBridge({
  socketPath: pinnedSocket,
  authToken: givenToken,
  reconnectDelayMs = 2000,
  onReady,
  onReconnect,
  onDiscovery
}: StdioRPCBridgeOptions) {
  /** The way to a server that answered, until a call finds it gone. */
  let route: ServerRoute | null = null
  let connecting: Promise<void> | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let discoveredToken: string | null = null
  /** The server turned down the token. */
  let refused = false
  /** The announced socket did not answer, so its port is worth a try. */
  let avoidSocket = false
  let connectedBefore = false
  let closed = false

  async function discover(): Promise<DiscoveryInfo | null> {
    const info = await readDiscoveryFile()
    if (!info) return null
    discoveredToken = info.authToken ?? discoveredToken
    onDiscovery?.(info)
    return info
  }

  const token = () => (givenToken === undefined ? discoveredToken : givenToken)

  async function findAddress(): Promise<ServerAddress | null> {
    const info = await discover()
    const byPort = info?.httpPort ? { port: info.httpPort } : null
    if (!platformHasUnixSockets()) return byPort
    if (pinnedSocket) return { socketPath: pinnedSocket }
    if (byPort && (avoidSocket || !info?.socketPath)) return byPort
    return { socketPath: info?.socketPath ?? (await getSocketPath()) }
  }

  async function connect(): Promise<void> {
    const address = await findAddress().catch(() => null)
    const found = address && { address, token: token() }
    const health = found && !closed ? await probe(found) : 'unreachable'
    connecting = null
    if (closed) return

    refused = health === 'refused'
    if (!found || health === 'refused' || health === 'unreachable') {
      lose(found)
      return
    }
    route = found
    avoidSocket = false
    if (!connectedBefore) onReady?.()
    else if (health === 'app') onReconnect?.()
    connectedBefore = true
  }

  /** Forgets a way that led nowhere and plans to look for another. */
  function lose(lost: ServerRoute | null) {
    // A call that fails late must not undo the connection made since.
    if (route && route !== lost) return
    route = null
    if (refused) discoveredToken = null
    else if (lost && 'socketPath' in lost.address) avoidSocket = true
    if (closed) return
    clearTimeout(retry)
    retry = setTimeout(() => void startConnecting(), reconnectDelayMs).unref()
  }

  function startConnecting(): Promise<void> {
    clearTimeout(retry)
    connecting ??= connect()
    return connecting
  }

  /** Between two tries, a call tries at once: the user may just have opened Kalka. */
  async function openRoute(): Promise<ServerRoute> {
    if (!route && !closed) await startConnecting()
    if (route) return route
    throw new Error(refused ? UNAUTHORIZED_MESSAGE : APP_NOT_RUNNING_MESSAGE)
  }

  /**
   * Runs a command in the app. A call that times out may still have run: closing the connection
   * takes nothing back.
   */
  async function sendRPC(body: RPCJSONObject): Promise<unknown> {
    let way = await openRoute()
    const timeout = rpcTimeoutMs(body) + CALL_MARGIN_MS
    const overdue = AbortSignal.timeout(timeout)
    const ask = () =>
      askServer(way, {
        method: 'POST',
        path: '/rpc',
        body,
        silenceMs: timeout - SILENCE_MARGIN_MS,
        signal: overdue
      })

    let answer: ServerAnswer
    try {
      answer = await ask()
      // A server that has restarted has made up a new token, and written it down for us.
      if (answer.status === UNAUTHORIZED && givenToken === undefined && (await discover())) {
        const renewed = { ...way, token: token() }
        if (route === way) route = renewed
        way = renewed
        answer = await ask()
      }
    } catch {
      if (overdue.aborted) throw new Error(`RPC timeout (${Math.round(timeout / 1000)}s)`)
      lose(way)
      throw new Error(APP_NOT_RUNNING_MESSAGE)
    }
    if (answer.status === UNAUTHORIZED) {
      refused = true
      lose(way)
      throw new Error(UNAUTHORIZED_MESSAGE)
    }
    return resultOf(answer)
  }

  /** Stops looking for a server; later calls fail as if Kalka were closed. */
  function close(): void {
    closed = true
    route = null
    clearTimeout(retry)
  }

  void startConnecting()
  return { sendRPC, close }
}
