import { once } from 'node:events'
import { chmod } from 'node:fs/promises'
import { createServer, type Server as HTTPServer } from 'node:http'
import type { ListenOptions, Socket } from 'node:net'

import { getRequestListener } from '@hono/node-server'
import type { Hono } from 'hono'
import type { WebSocketServer } from 'ws'

import { errorMessage } from '#mcp/json'
import { getSocketPath, makeParentDir } from '#mcp/transport/paths'
import { claimSocketPath, removeClosedSocket } from '#mcp/transport/socket'

/** How long the last connections get to close by themselves once everything else is closed. */
const LAST_CONNECTIONS_MS = 5_000

/** One address the server answers on. `close` also cleans up what listening left behind. */
interface Listener {
  server: HTTPServer
  close: () => Promise<void>
}

/** What each address serves: the HTTP routes, and WebSocket connections. */
export interface Endpoints {
  app: Hono
  wss: WebSocketServer
}

/** The connections a server has open, kept up to date. */
function openConnections(server: HTTPServer): ReadonlySet<Socket> {
  const open = new Set<Socket>()
  server.on('connection', (socket) => {
    open.add(socket)
    socket.once('close', () => open.delete(socket))
  })
  return open
}

async function listen({ app, wss }: Endpoints, options: ListenOptions): Promise<Listener> {
  const respond = getRequestListener(app.fetch)
  const server = createServer((request, response) => void respond(request, response))
  server.on('upgrade', (request, socket, head) =>
    wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request))
  )
  const connections = openConnections(server)

  const listening = once(server, 'listening')
  try {
    server.listen(options)
    await listening
  } catch (error) {
    server.close()
    throw error
  }
  server.on('error', (error) => console.error('[MCP] Listener error:', error))

  // Node.js leaves connections that became WebSockets out of `closeAllConnections`.
  const disconnect = () => {
    server.closeAllConnections()
    for (const socket of connections) socket.destroy()
  }
  return {
    server,
    async close() {
      disconnect()
      const late = setTimeout(() => disconnect(), LAST_CONNECTIONS_MS).unref()
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
      clearTimeout(late)
    }
  }
}

/** Listens on a socket only this user can open: at `chosenPath`, or at the usual place. */
export async function listenOnSocket(
  endpoints: Endpoints,
  chosenPath: string | null
): Promise<Listener & { path: string }> {
  if (chosenPath) await makeParentDir(chosenPath)
  const path = chosenPath ?? (await getSocketPath())
  // Bun on Linux would silently take the path from a server that still listens on it.
  if (!(await claimSocketPath(path))) {
    const inUse = new Error(`listen EADDRINUSE: address already in use ${path}`)
    throw Object.assign(inUse, { code: 'EADDRINUSE' })
  }

  const listener = await listen(endpoints, { path })
  const close = async () => {
    await listener.close()
    await removeClosedSocket(path)
  }
  // Until this succeeds, only the auth token keeps others out; without either, do not serve.
  try {
    await chmod(path, 0o600)
  } catch (error) {
    await close().catch(() => undefined)
    throw new Error(
      `Socket chmod failed — refusing to serve with insecure permissions: ${errorMessage(error)}`
    )
  }
  return { server: listener.server, path, close }
}

/** Listens on this computer's loopback address; port 0 takes any free one. */
export async function listenOnPort(
  endpoints: Endpoints,
  wantedPort: number
): Promise<Listener & { port: number }> {
  const listener = await listen(endpoints, { host: '127.0.0.1', port: wantedPort })
  const address = listener.server.address()
  const port = typeof address === 'object' && address ? address.port : wantedPort
  return { ...listener, port }
}
