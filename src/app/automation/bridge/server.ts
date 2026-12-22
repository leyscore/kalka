import * as v from 'valibot'

import { randomHex } from '@kalka/scene-graph/random'

import { endAgentSession, readAgentSession } from '@/app/automation/agents'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { isUnknownRecord } from '@/app/automation/bridge/target'
import { BRIDGE_URL } from '@/app/automation/mcp/address'
import type { EditorStore } from '@/app/editor/active-store'

const RECONNECT_MS = 2000
/** The close code of a connection either side ended on purpose. */
const NORMAL_CLOSE = 1000

/** A request from the MCP server. It also sends notices, such as one to register, not for here. */
const requestMessage = v.object({
  type: v.literal('request'),
  command: v.string(),
  id: v.pipe(v.string(), v.nonEmpty()),
  args: v.optional(v.unknown())
})
type RequestMessage = v.InferOutput<typeof requestMessage>

/**
 * Which connections each MCP session's calls came over. All bridges share it: restarting MCP opens
 * a bridge while the old socket is still closing, and that close must not end a session the new
 * connection carries.
 */
const carriers = new Map<string, Set<WebSocket>>()

function noteCarrier(args: unknown, socket: WebSocket): void {
  const session = isUnknownRecord(args) ? readAgentSession(args.agent)?.session : undefined
  if (session) carriers.set(session, (carriers.get(session) ?? new Set()).add(socket))
}

/** Ends the sessions that reached the app over `socket` alone, whose agents then leave. */
function dropCarrier(socket: WebSocket): void {
  for (const [session, sockets] of carriers) {
    const wasLast = sockets.delete(socket) && sockets.size === 0
    if (!wasLast) continue
    carriers.delete(session)
    endAgentSession(session)
  }
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function readRequest(data: unknown): RequestMessage | null {
  try {
    const message: unknown = JSON.parse(String(data))
    return v.is(requestMessage, message) ? message : null
  } catch (error) {
    console.warn('Failed to parse WebSocket message:', error)
    return null
  }
}

/**
 * Connects the page to the MCP server, runs the commands it sends on the live documents, and
 * answers each. A lost connection comes back by itself until `disconnect`.
 */
export function connectAutomation(
  getStore: () => EditorStore,
  authToken?: string | null,
  url = BRIDGE_URL
) {
  const token = authToken ?? randomHex(32)
  const commands = createAutomationCommandHandlers(makeFigmaFromStore)
  let current: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let wanted = true

  const reconnectLater = () => {
    clearTimeout(retry)
    retry = setTimeout(connect, RECONNECT_MS)
  }

  /** The answer to a request as text; a result that cannot be written down is a failure too. */
  async function answer({ id, command, args }: RequestMessage): Promise<string> {
    const head = { type: 'response', id }
    try {
      const response = await commands.handleRequest(getStore(), command, args)
      return JSON.stringify({ ...head, ...(response as object) })
    } catch (error) {
      return JSON.stringify({ ...head, ok: false, error: reasonOf(error) })
    }
  }

  function connect(): void {
    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch (error) {
      console.error('[Automation] WebSocket constructor failed:', reasonOf(error))
      reconnectLater()
      return
    }
    current = socket

    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'register', token }))
      console.debug('[Automation] WebSocket connected to MCP server')
    }
    socket.onmessage = async ({ data }) => {
      const request = readRequest(data)
      if (!request) return
      noteCarrier(request.args, socket)
      const response = await answer(request)
      if (socket.readyState === WebSocket.OPEN) socket.send(response)
    }
    socket.onerror = (event) => {
      console.warn('[Automation] WebSocket error:', event)
      socket.close()
    }
    socket.onclose = ({ code, reason }) => {
      if (current === socket) current = null
      dropCarrier(socket)
      if (!wanted || code === NORMAL_CLOSE) return
      console.warn('[Automation] WebSocket closed:', `code=${code} reason=${reason}`)
      reconnectLater()
    }
  }

  connect()
  return {
    token,
    disconnect() {
      wanted = false
      clearTimeout(retry)
      current?.close()
      current = null
    }
  }
}
