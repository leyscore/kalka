import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'

import { bearerToken, isAuthorized, mcpRequestToken } from '#mcp/auth'
import { MCP_CORS_HEADERS, MCP_CORS_METHODS, MCP_EXPOSED_HEADERS } from '#mcp/http-options'
import { errorMessage, isJSONObject, type RPCSender } from '#mcp/json'
import { ASSET_ROUTE, type AssetLinks } from '#mcp/server/assets'
import { requestGuard } from '#mcp/server/guard'
import { installCommand } from '#mcp/server/install-command'
import { newSession, type MCPSessions } from '#mcp/server/sessions'
import type { ToolDescriptor } from '#mcp/tool/metadata'

const MCP_METHODS = ['GET', 'POST', 'DELETE']

export interface RoutesOptions {
  version: string
  /** `null` lets everyone who gets past the guard in. */
  authToken: string | null
  allowedOrigins: readonly string[]
  isAppConnected: () => boolean
  sendRPC: RPCSender
  sessions: MCPSessions
  assets: AssetLinks
  toolDescriptors: () => Promise<ToolDescriptor[]>
}

/** The server's HTTP side: `/health`, `/assets`, `/rpc` for Kalka's own tools, and `/mcp`. */
export function createRoutes(options: RoutesOptions): Hono {
  const { authToken, allowedOrigins, sessions, assets } = options
  const mayPass = (token: string | null) => isAuthorized(token, authToken)
  const app = new Hono()

  app.use(requestGuard(allowedOrigins))
  if (allowedOrigins.length > 0) {
    app.use(
      cors({
        origin: [...allowedOrigins],
        allowMethods: MCP_CORS_METHODS,
        allowHeaders: MCP_CORS_HEADERS,
        exposeHeaders: MCP_EXPOSED_HEADERS
      })
    )
  }

  // Anyone on this computer may ask whether Kalka runs; what it allows is for those with the token.
  app.get('/health', async (c) => {
    const listTools =
      c.req.query('tools') !== '0' && mayPass(bearerToken(c.req.header('authorization')))
    return c.json({
      status: options.isAppConnected() ? 'ok' : 'no_app',
      version: options.version,
      installCommand: await installCommand(options.version),
      authRequired: authToken !== null,
      ...(listTools ? { tools: await options.toolDescriptors() } : {})
    })
  })

  // No token here: the name of a file is 128 random bits that only the client it was made for got,
  // so an agent can hand the link to a program that has no token.
  app.get(`${ASSET_ROUTE}/:file`, assets.serve)

  app.post('/rpc', async (c) => {
    if (!mayPass(bearerToken(c.req.header('authorization')))) return unauthorized(c)
    const body: unknown = await c.req.json().catch(() => null)
    if (!isJSONObject(body)) return c.json({ error: 'Invalid request body' }, 400)
    try {
      return c.json(await options.sendRPC(body))
    } catch (error) {
      return c.json({ ok: false, error: errorMessage(error) }, 502)
    }
  })

  app.all('/mcp', async (c) => {
    const token = mcpRequestToken(c.req.header('authorization'), c.req.header('x-mcp-token'))
    return mayPass(token) ? answerMCP(c, sessions) : unauthorized(c)
  })

  return app
}

const unauthorized = (c: Context) => c.json({ error: 'Unauthorized' }, 401)
const shuttingDown = (c: Context) => c.json({ error: 'MCP server is shutting down' }, 503)

async function answerMCP(c: Context, sessions: MCPSessions): Promise<Response> {
  const { method, raw: request } = c.req
  if (!MCP_METHODS.includes(method)) {
    return c.json({ error: 'Method not allowed' }, 405, { Allow: MCP_METHODS.join(', ') })
  }
  if (sessions.isClosed()) return shuttingDown(c)

  const id = c.req.header('mcp-session-id')
  if (id) {
    const answer = sessions.find(id)
    if (!answer) return c.json({ error: 'MCP session not found' }, 404)
    try {
      return await answer(request)
    } finally {
      // The SDK refuses some of these requests, yet the client is leaving all the same.
      if (method === 'DELETE') await sessions.end(id)
    }
  }

  // Sessions are few, so only the request that can initialize one gets to open it.
  if (method !== 'POST') return c.json({ error: 'Missing MCP session id' }, 400)
  const opened = await sessions.open(await newSession(request))
  if (opened === 'closed') return shuttingDown(c)
  if (opened === 'too_many') {
    return c.json({ error: 'Too many active MCP sessions' }, 503, { 'Retry-After': '5' })
  }
  return opened(request)
}
