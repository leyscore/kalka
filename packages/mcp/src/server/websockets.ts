import { WebSocketServer, type WebSocket } from 'ws'

import type { BrowserRPCBridge } from '#mcp/browser-rpc'
import { verifyWebSocketClient } from '#mcp/server/guard'

const HEARTBEAT_MS = 5_000
/** How long clients get to say goodbye when the server stops. */
const GOODBYE_MS = 2_000
const GOING_AWAY = 1001

/** Accepts WebSocket connections for the bridge, and drops those that stop answering pings. */
export function acceptWebSockets(
  bridge: BrowserRPCBridge,
  allowedOrigins: readonly string[]
): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    verifyClient: verifyWebSocketClient(allowedOrigins)
  })
  /** Clients that have been silent since the last ping. */
  const silent = new WeakSet<WebSocket>()

  wss.on('connection', (ws) => {
    const heard = () => silent.delete(ws)
    ws.on('pong', heard)
    ws.on('message', (raw) => {
      heard()
      bridge.handleMessage(Buffer.from(raw as Buffer).toString('utf8'), ws)
    })
    ws.on('close', () => bridge.handleClose(ws))
    ws.on('error', () => ws.terminate())
    bridge.handleConnection(ws)
  })

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (silent.has(ws)) {
        ws.terminate()
        continue
      }
      silent.add(ws)
      if (ws.readyState === ws.OPEN) ws.ping()
    }
  }, HEARTBEAT_MS).unref()
  wss.on('close', () => clearInterval(heartbeat))
  return wss
}

/** Asks every client to leave, then disconnects the ones that take too long. */
export async function closeWebSockets(wss: WebSocketServer): Promise<void> {
  // `close` waits for the clients to go but does not ask them to.
  for (const ws of wss.clients) ws.close(GOING_AWAY, 'Server shutting down')
  const impatience = setTimeout(() => {
    for (const ws of wss.clients) ws.terminate()
  }, GOODBYE_MS).unref()
  await new Promise<void>((resolve) => {
    wss.close(() => resolve())
  })
  clearTimeout(impatience)
}
