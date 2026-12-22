import { randomBytes } from 'node:crypto'
import type { Server as HTTPServer } from 'node:http'

import { compact } from 'es-toolkit/array'
import type { Hono } from 'hono'

import { createBrowserRPCBridge } from '#mcp/browser-rpc'
import type { RPCSender } from '#mcp/json'
import { announce } from '#mcp/server/announcement'
import { createAssetLinks } from '#mcp/server/assets'
import { listenOnPort, listenOnSocket, type Endpoints } from '#mcp/server/listeners'
import { createRoutes } from '#mcp/server/routes'
import { createMCPSessions } from '#mcp/server/sessions'
import { runCleanups, type Cleanup } from '#mcp/server/shutdown'
import { checkTimeout, stopWithoutApp } from '#mcp/server/watchdog'
import { acceptWebSockets, closeWebSockets } from '#mcp/server/websockets'
import type { ToolDescriptor, ToolPolicy } from '#mcp/tool/metadata'
import { applyToolPolicy } from '#mcp/tool/policy'
import { scopeRPC, type MCPToolScope } from '#mcp/tool/scope'
import type { MCPToolList } from '#mcp/tool/short-list'
import { platformHasUnixSockets } from '#mcp/transport/paths'

import packageJSON from '../package.json' with { type: 'json' }

export const MCP_VERSION: string = packageJSON.version

const DEFAULT_PORT = 7600

/** Where the server listens. */
interface ListenOptions {
  /** Where to put the Unix domain socket instead of the usual place. */
  socketPath?: string | null
  /** Whether to listen on TCP too, for clients that cannot open a socket. Off by default. */
  withTcp?: boolean
  /** Port for HTTP and WebSocket with `withTcp`; 0 takes any free one. Defaults to 7600. */
  httpPort?: number
}

/** Who may call the server, and what they can do there. */
interface AccessOptions {
  /** What clients must show. Left out, the server makes one up; `null` turns authentication off. */
  authToken?: string | null
  /** The origins whose pages may call the server. None by default. */
  corsOrigin?: string | readonly string[] | null
  /** `document`, the default, or `selection` to share nothing but what the user has selected. */
  scope?: MCPToolScope
  /**
   * What agents on this computer are told about: every tool (default), or the ones a design needs
   * with a search for the others. The app's own chats and remote agents always get every tool.
   */
  toolList?: MCPToolList
  /** The folder that tools may read and write files in; without one they touch no file. */
  mcpRoot?: string | null
  /** Tools that no client is offered. */
  disabledTools?: Iterable<string>
  /** Whether clients may run scripts. Off by default. */
  enableEval?: boolean
}

/** How long the server waits for the app, in milliseconds. */
interface WaitOptions {
  /** How long a call waits for an app to attach before it fails. Defaults to 10 seconds. */
  appWaitTimeoutMs?: number
  /**
   * Stops the server when no app is attached for this long, at the start or after one has left. The
   * app sets it on the servers it starts, so that a crash leaves none behind. Off (0) by default: a
   * server started by hand may wait for an app as long as it takes.
   */
  appAttachTimeoutMs?: number
}

export interface ServerOptions extends ListenOptions, AccessOptions, WaitOptions {}

export interface ServerHandle {
  app: Hono
  /** The server behind the socket, or behind the TCP port without one. */
  server: HTTPServer
  socketPath: string | null
  /** 0 when the server does not listen on TCP. */
  httpPort: number
  /** Stops listening, disconnects every client, and removes the socket and discovery files. */
  close: () => Promise<void>
}

export async function startServer(options: ServerOptions = {}): Promise<ServerHandle> {
  checkTimeout('appAttachTimeoutMs', options.appAttachTimeoutMs)
  checkTimeout('appWaitTimeoutMs', options.appWaitTimeoutMs)
  const authToken =
    options.authToken === undefined ? randomBytes(16).toString('hex') : options.authToken
  if (authToken === null && options.withTcp) warnOfOpenPort(options.httpPort ?? DEFAULT_PORT)

  const { app, wss, bridge, assets, policy, cleanups } = createRuntime(options, authToken)
  try {
    const { server, ...address } = await openListeners({ app, wss }, options, cleanups)
    assets.listenOn(address.httpPort)
    const withdraw = await announce({
      ...address,
      authToken,
      version: MCP_VERSION,
      disabledTools: policy.disabledTools,
      scope: policy.scope
    })
    // First to go, so that nobody finds a server that is on its way out.
    cleanups.unshift(withdraw)

    let closing: Promise<void> | undefined
    const close = () => (closing ??= runCleanups(cleanups))
    if (options.appAttachTimeoutMs) stopWithoutApp(bridge, options.appAttachTimeoutMs, close)
    return { app, server, ...address, close }
  } catch (error) {
    await runCleanups(cleanups).catch(() => undefined)
    throw error
  }
}

/** Listens wherever this platform and the options allow; `cleanups` gets what undoes it. */
async function openListeners(
  endpoints: Endpoints,
  { socketPath = null, httpPort = DEFAULT_PORT, withTcp = false }: ServerOptions,
  cleanups: Cleanup[]
): Promise<Pick<ServerHandle, 'server' | 'socketPath' | 'httpPort'>> {
  const socket = platformHasUnixSockets() ? await listenOnSocket(endpoints, socketPath) : null
  if (socket) cleanups.push(socket.close)
  const tcp = withTcp ? await listenOnPort(endpoints, httpPort) : null
  if (tcp) cleanups.push(tcp.close)
  const server = socket?.server ?? tcp?.server
  if (server) return { server, socketPath: socket?.path ?? null, httpPort: tcp?.port ?? 0 }
  throw new Error(
    'MCP server has no active listeners (both socket and TCP are unavailable). ' +
      'Ensure Unix domain sockets are supported on this platform or enable TCP with withTcp: true.'
  )
}

function warnOfOpenPort(port: number) {
  process.stderr.write(
    `WARNING: MCP server is running without authentication on TCP port ${port}. ` +
      'Any local process can interact with the server. ' +
      'Set KALKA_MCP_AUTH_TOKEN to enable auth, or use PORT=0 for socket-only transport.\n'
  )
}

/** Everything behind the listeners, with the steps that take it down again. */
function createRuntime(options: ServerOptions, authToken: string | null) {
  const mcpRoot = options.mcpRoot ?? null
  const allowedOrigins = compact([options.corsOrigin].flat())
  const policy: ToolPolicy = {
    allowEval: options.enableEval ?? false,
    disabledTools: [...new Set(options.disabledTools)],
    scope: options.scope ?? 'document'
  }
  const assets = createAssetLinks()

  const sessions = createMCPSessions({
    serverVersion: MCP_VERSION,
    toolList: options.toolList,
    async registerTools(server, agentSession, toolList, transportCarriesRequests, onToolSettled) {
      const { registerTools } = await import('#mcp/tool/registration')
      registerTools(server, {
        policy,
        toolList,
        mcpRoot,
        sendRPC,
        agentSession,
        transportCarriesRequests,
        onToolSettled
      })
    },
    onSessionClosed(session) {
      // An app that is gone shows no agents, so it does not matter if this fails.
      sendRPC({ command: 'agent_session_closed', args: { session } }).catch(() => undefined)
    }
  })
  const bridge = createBrowserRPCBridge({
    authToken,
    onConnectionChange: () => sessions.notifyToolsChanged(),
    appWaitTimeoutMs: options.appWaitTimeoutMs
  })
  // Whoever calls, the app is asked for no more than the scope, and gets its files served for a while.
  const sendRPC: RPCSender = assets.wrap(scopeRPC(bridge.sendRPC, policy.scope))

  let catalog: Promise<ToolDescriptor[]> | undefined
  const listTools = async () => {
    const { createToolDescriptors } = await import('#mcp/tool/manifest')
    return applyToolPolicy(createToolDescriptors(mcpRoot !== null), policy)
  }

  const app = createRoutes({
    version: MCP_VERSION,
    authToken,
    allowedOrigins,
    isAppConnected: bridge.isConnected,
    sendRPC,
    sessions,
    assets,
    toolDescriptors: () => (catalog ??= listTools())
  })
  const wss = acceptWebSockets(bridge, allowedOrigins)
  const cleanups: Cleanup[] = [bridge.close, () => sessions.closeAll(), () => closeWebSockets(wss)]
  return { app, wss, bridge, assets, policy, cleanups }
}
