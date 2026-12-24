import { randomUUID } from 'node:crypto'

import {
  isJSONRPCResultResponse,
  McpServer,
  WebStandardStreamableHTTPServerTransport
} from '@modelcontextprotocol/server'
import { withTimeout } from 'es-toolkit/promise'
import * as v from 'valibot'

import { MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER, MCP_REMOTE_HEADER } from '@kalka/core/constants'

import { errorMessage } from '#mcp/json'
import { createServerIdentity } from '#mcp/server/identity'
import { createPendingRequests } from '#mcp/server/pending-requests'
import { MCP_AGENT_KINDS, type MCPAgentKind, type MCPAgentSession } from '#mcp/tool/metadata'
import type { MCPToolSettled } from '#mcp/tool/registration'
import type { MCPToolList } from '#mcp/tool/short-list'

type Session = {
  id: string
  server: McpServer
  transport: WebStandardStreamableHTTPServerTransport
  requests: ReturnType<typeof createPendingRequests>
  /** When a request last began or ended. */
  usedAt: number
  /** Requests still being answered. A session with some neither expires nor gives way. */
  busy: number
  /** Whether the client has introduced itself. Until then the session is no agent. */
  initialized: boolean
}

interface MCPSessionsOptions {
  serverVersion: string
  /** What agents on this computer are told about; the app's chats and remote agents get it all. */
  toolList?: MCPToolList
  /** `streams` says whether the session can carry requests from the server during a call. */
  registerTools: (
    server: McpServer,
    session: MCPAgentSession,
    toolList: MCPToolList,
    streams: boolean,
    onToolSettled: MCPToolSettled
  ) => void | Promise<void>
  /** Lets the app take the agent of a finished session off the screen. */
  onSessionClosed?: (sessionId: string) => void
}

/** The capabilities part of an `initialize` request, alone or in a batch. */
const InitializeMessage = v.looseObject({
  method: v.literal('initialize'),
  params: v.looseObject({
    capabilities: v.looseObject({
      elicitation: v.optional(v.unknown()),
      sampling: v.optional(v.unknown())
    })
  })
})
const InitializeBody = v.union([InitializeMessage, v.array(v.unknown())])

/** What a new session is: who sends its calls, and whether its answers stream. */
export interface NewSession {
  kind: MCPAgentKind
  /** Whether the client can answer the server's own requests, such as a form for the user. */
  streams: boolean
  /** The request came through a Kalka server's relay, from a remote agent. */
  remote?: boolean
  /** The person lets this agent look and change nothing. */
  readOnly?: boolean
}

/**
 * Whether a session's first request comes from a client that can answer the server's own requests
 * (elicitation or sampling), read from its `initialize` capabilities without consuming the body.
 */
async function answersServerRequests(request: Request): Promise<boolean> {
  if (request.method !== 'POST') return false
  const text = await request
    .clone()
    .text()
    .catch(() => '')
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), InitializeBody), text)
  if (!parsed.success) return false
  const messages = Array.isArray(parsed.output) ? parsed.output : [parsed.output]
  return messages.some((message) => {
    const initialize = v.safeParse(InitializeMessage, message)
    if (!initialize.success) return false
    const { elicitation, sampling } = initialize.output.params.capabilities
    return elicitation !== undefined || sampling !== undefined
  })
}

/** The session a request without a session ID opens, from its agent header and capabilities. */
export async function newSession(request: Request): Promise<NewSession> {
  const header = request.headers.get(MCP_AGENT_HEADER)
  return {
    kind: MCP_AGENT_KINDS.find((kind) => kind === header) ?? 'mcp',
    streams: await answersServerRequests(request),
    remote: request.headers.get(MCP_REMOTE_HEADER) === '1',
    readOnly: request.headers.get(MCP_READ_ONLY_HEADER) === '1'
  }
}

const MAX_SESSIONS = 10
const EXPIRES_AFTER_MS = 15 * 60_000
/**
 * When every place is taken, a session idle this long gives way to a new one. Clients that crash
 * do not close their session, and would otherwise keep everyone out until it expires.
 */
const GIVES_WAY_AFTER_MS = 60_000
const CLOSE_TIMEOUT_MS = 5_000

function warn(what: string, error: unknown) {
  process.stderr.write(`  MCP session: ${what} warning (${errorMessage(error)})\n`)
}

async function closeResources({
  transport,
  server
}: Pick<Session, 'transport' | 'server'>): Promise<void> {
  await withTimeout(() => transport.close(), CLOSE_TIMEOUT_MS).catch((error) =>
    warn('transport close', error)
  )
  await withTimeout(() => server.close(), CLOSE_TIMEOUT_MS).catch((error) =>
    warn('server close', error)
  )
}

/**
 * Whether the answer to a session's first request opened it. The SDK names the session before it
 * looks at the request, so a 200 with the session header may still hold a JSON-RPC error.
 */
async function hasInitialized(response: Response, id: string): Promise<boolean> {
  if (!response.ok || response.headers.get('mcp-session-id') !== id) return false
  // The SDK answers with an event stream only once the session is open.
  if (response.headers.get('content-type')?.includes('text/event-stream')) return true
  const answer: unknown = await response
    .clone()
    .json()
    .catch(() => undefined)
  return isJSONRPCResultResponse(answer)
}

/** Answers the requests of one session. */
export type SessionHandler = (request: Request) => Promise<Response>
export type SessionRefusal = 'closed' | 'too_many'

export type MCPSessions = ReturnType<typeof createMCPSessions>

/** The HTTP clients connected to the server, each with an MCP server of its own. */
export function createMCPSessions({
  serverVersion,
  toolList = 'full',
  registerTools,
  onSessionClosed
}: MCPSessionsOptions) {
  const sessions = new Map<string, Session>()
  /** Work under way for sessions not in the map yet, or no longer. It counts against the limit. */
  const opening = new Set<Promise<unknown>>()
  const ending = new Map<string, Promise<void>>()
  let closed = false

  /** Ends a session; when it is ending already, waits for that. */
  function end(id: string): Promise<void> {
    const session = sessions.get(id)
    if (!session) return ending.get(id) ?? Promise.resolve()
    sessions.delete(id)
    try {
      if (session.initialized) onSessionClosed?.(id)
    } catch (error) {
      warn('close notification', error)
    }
    const task = closeResources(session).finally(() => ending.delete(id))
    ending.set(id, task)
    return task
  }

  /** Sessions nobody has used since `time`, the longest idle first. */
  function idleSince(time: number): Session[] {
    return [...sessions.values()]
      .filter(({ busy, usedAt }) => busy === 0 && usedAt <= time)
      .sort((a, b) => a.usedAt - b.usedAt)
  }

  /** Whether one more session fits, once the expired ones, or else an idle one, are gone. */
  function makeRoom(): boolean {
    const now = Date.now()
    for (const { id } of idleSince(now - EXPIRES_AFTER_MS)) void end(id)
    if (sessions.size + opening.size + ending.size < MAX_SESSIONS) return true
    const idlest = idleSince(now - GIVES_WAY_AFTER_MS).at(0)
    if (idlest) void end(idlest.id)
    return idlest !== undefined
  }

  async function answer(session: Session, request: Request): Promise<Response> {
    session.busy += 1
    session.usedAt = Date.now()
    try {
      const response = await session.requests.handle(request)
      session.initialized ||= await hasInitialized(response, session.id)
      return response
    } finally {
      session.busy -= 1
      session.usedAt = Date.now()
      // A session its first request did not open would hold a place for nothing.
      if (!session.initialized) await end(session.id)
    }
  }

  const handlerOf =
    (session: Session): SessionHandler =>
    (request) =>
      answer(session, request)

  async function create(
    id: string,
    { kind, streams, remote = false, readOnly = false }: NewSession
  ) {
    const listed = kind === 'mcp' && !remote ? toolList : 'full'
    const server = new McpServer(...createServerIdentity(serverVersion, listed))
    // Plain JSON has no room for the server's own requests, such as a form for the user, so a
    // client that can answer those gets its results as event streams.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => id,
      enableJsonResponse: !streams
    })
    const requests = createPendingRequests(transport)
    try {
      await registerTools(
        server,
        { id, kind, remote, readOnly },
        listed,
        streams,
        requests.releaseCancelled
      )
      await server.connect(transport)
      // `closeAll` may have run in the meantime, and it only ends the sessions it can see.
      if (closed) throw new Error('Session manager closed during session creation')
    } catch (error) {
      await closeResources({ transport, server })
      throw error
    }

    const session: Session = {
      id,
      server,
      transport,
      requests,
      usedAt: Date.now(),
      busy: 0,
      initialized: false
    }
    // The client may end the session too; the SDK's own handler has its cleanup to do first.
    const sdkCleanup = transport.onclose
    transport.onclose = () => {
      requests.close()
      try {
        sdkCleanup?.()
      } finally {
        void end(id)
      }
    }
    sessions.set(id, session)
    return handlerOf(session)
  }

  return {
    /** Opens a session for a client's first request, or says why it cannot. */
    async open(
      client: NewSession,
      id: string = randomUUID()
    ): Promise<SessionHandler | SessionRefusal> {
      if (closed) return 'closed'
      if (!makeRoom()) return 'too_many'
      const creation = create(id, client)
      opening.add(creation)
      try {
        return await creation
      } catch (error) {
        // oxlint-disable-next-line no-unnecessary-condition -- `closeAll` sets it meanwhile.
        if (closed) return 'closed'
        throw error
      } finally {
        opening.delete(creation)
      }
    },

    find(id: string): SessionHandler | null {
      const session = sessions.get(id)
      return session ? handlerOf(session) : null
    },

    end,

    isClosed: () => closed,

    notifyToolsChanged() {
      for (const { server } of sessions.values()) {
        try {
          server.sendToolListChanged()
        } catch (error) {
          warn('tool list notification', error)
        }
      }
    },

    /** Ends every session, those still opening included, and refuses new ones. */
    async closeAll(): Promise<void> {
      closed = true
      const ends = [...sessions.keys()].map((id) => end(id))
      await Promise.allSettled(opening)
      await Promise.allSettled([...ends, ...ending.values()])
    }
  }
}
