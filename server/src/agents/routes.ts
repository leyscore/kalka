import * as v from 'valibot'

import { challengeOf, sameSecret } from '../crypto'
import type { Env, User } from '../env'
import { clientIp, CORS_HEADERS, directoryOf, HttpError, json, publicUrl, relayOf } from '../http'
import { agentLimits, setting } from '../env'
import { authorizePage } from './page'
import { offlineAnswer } from './offline'
import { phoneRequest } from './phone'
import { DEVICE_HEADER, DeviceShape, type RelayRequest } from './relay'
import { RATE_LIMIT_MESSAGE, toolCallCount, weeklyLimitMessage } from './usage'

/**
 * Remote MCP: agents that run elsewhere (a cloud VM, a hosted assistant) reach a member's Kalka
 * app through this server. They sign in with OAuth 2.1 (dynamic client registration, the
 * authorization code flow with PKCE, rotating refresh tokens), then speak MCP over Streamable HTTP
 * at `/mcp`; the server relays each request to the app, which answers from its own MCP server.
 */

export const MCP_PATH = '/mcp'
const RESOURCE_METADATA = '/.well-known/oauth-protected-resource'
const SERVER_METADATA = '/.well-known/oauth-authorization-server'
const MCP_HEADERS = ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id']
const MCP_EXPOSED = 'Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate'
const MAX_REQUEST_BYTES = 4 * 1024 * 1024
const MINUTE = 60 * 1000

const Registration = v.object({
  client_name: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(120))),
  redirect_uris: v.pipe(v.array(v.pipe(v.string(), v.maxLength(2000))), v.minLength(1), v.maxLength(10)),
  token_endpoint_auth_method: v.optional(v.string())
})
const Approval = v.object({
  clientId: v.pipe(v.string(), v.maxLength(64)),
  redirectUri: v.pipe(v.string(), v.maxLength(2000)),
  codeChallenge: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/)),
  state: v.optional(v.pipe(v.string(), v.maxLength(2000))),
  resource: v.optional(v.pipe(v.string(), v.maxLength(2000)))
})
/** Apps from before devices had names send no body, or an empty object. */
const TicketRequest = v.fallback(
  v.pipe(v.string(), v.parseJson(), v.object({ device: v.fallback(v.nullable(DeviceShape), null) })),
  { device: null }
)
const CodeValue = v.object({
  userId: v.string(),
  clientId: v.string(),
  redirectUri: v.string(),
  challenge: v.string()
})

function bearer(request: Request): string | null {
  const header = request.headers.get('Authorization') ?? ''
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null
}

async function sessionUser(env: Env, request: Request): Promise<User> {
  const token = bearer(request)
  const user = token ? await directoryOf(env).authenticate(token) : null
  if (!user) throw new HttpError(401, 'Sign in again.')
  return user
}

async function limit(env: Env, key: string, max: number, windowMs: number): Promise<void> {
  if (!(await directoryOf(env).hit(key, max, windowMs))) {
    throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.')
  }
}

/** Remote agents are on unless the server turns them off with `KALKA_REMOTE_AGENTS=false`. */
export function remoteAgentsEnabled(env: Env): boolean {
  return setting(env, 'KALKA_REMOTE_AGENTS') !== 'false'
}

/**
 * Where a client may be sent back after sign-in: an `https` address, a loopback `http` address
 * (a client listening on this computer), or an app's own scheme. Never a script or a file.
 */
export function isRedirectUri(uri: string): boolean {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (url.hash) return false
  const scheme = url.protocol.slice(0, -1)
  if (scheme === 'https') return true
  if (scheme === 'http') return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return /^[a-z][a-z0-9+.-]*$/.test(scheme) && !['javascript', 'data', 'file', 'vbscript', 'blob', 'about', 'ws', 'wss'].includes(scheme)
}

/**
 * Whether a redirect URI is one the client registered. A loopback address matches on any port
 * (RFC 8252, section 7.3): an agent on the member's computer listens wherever a port is free.
 */
export function redirectMatches(registered: readonly string[], uri: string): boolean {
  if (registered.includes(uri)) return true
  const loopback = (text: string): URL | null => {
    try {
      const url = new URL(text)
      return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url : null
    } catch {
      return null
    }
  }
  const asked = loopback(uri)
  if (!asked) return false
  return registered.some((item) => {
    const known = loopback(item)
    return known !== null && known.hostname === asked.hostname && known.pathname === asked.pathname && known.search === asked.search
  })
}

function withQuery(uri: string, params: Record<string, string | undefined>): string {
  const url = new URL(uri)
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, value)
  return url.toString()
}

function oauthError(error: string, description: string, status = 400): Response {
  return new Response(JSON.stringify({ error, error_description: description }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS_HEADERS }
  })
}

function tokenResponse(tokens: { accessToken: string; refreshToken: string; expiresIn: number }): Response {
  return new Response(
    JSON.stringify({
      access_token: tokens.accessToken,
      token_type: 'Bearer',
      expires_in: tokens.expiresIn,
      refresh_token: tokens.refreshToken,
      scope: 'mcp'
    }),
    { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Pragma: 'no-cache', ...CORS_HEADERS } }
  )
}

/** The request's form or JSON fields, as the token endpoint accepts both. */
async function fields(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get('Content-Type') ?? ''
  const text = await request.text()
  if (type.includes('application/json')) {
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.unknown())), text)
    if (!parsed.success) return {}
    return Object.fromEntries(Object.entries(parsed.output).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  }
  return Object.fromEntries(new URLSearchParams(text))
}

function metadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp'],
    // The code comes back with `iss` (RFC 9207), so a client can tell this server from another.
    authorization_response_iss_parameter_supported: true
  }
}

function unauthorized(origin: string, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer resource_metadata="${origin}${RESOURCE_METADATA}"`,
      ...CORS_HEADERS,
      'Access-Control-Expose-Headers': MCP_EXPOSED
    }
  })
}

const WithId = v.looseObject({ id: v.union([v.string(), v.number()]) })

/**
 * A JSON-RPC error for the request's id (each id of a batch), so an agent shows the reason
 * instead of a bare status. `data` tells a client which limit it met and when it lifts.
 */
function refusal(
  body: string,
  status: number,
  message: string,
  extra: { data?: Record<string, unknown>; headers?: Record<string, string> } = {}
): Response {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson()), body)
  const batch = parsed.success && Array.isArray(parsed.output)
  const messages: unknown[] = !parsed.success ? [] : Array.isArray(parsed.output) ? parsed.output : [parsed.output]
  const error = { code: -32000, message, ...(extra.data ? { data: extra.data } : {}) }
  const answers = messages.flatMap((item) => {
    const withId = v.safeParse(WithId, item)
    return withId.success ? [{ jsonrpc: '2.0', id: withId.output.id, error }] : []
  })
  const payload = answers.length === 0 ? { error: message } : batch ? answers : answers[0]
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS, 'Access-Control-Expose-Headers': MCP_EXPOSED, ...extra.headers }
  })
}

async function mcp(env: Env, request: Request, origin: string): Promise<Response> {
  if (request.method === 'GET') {
    // Server-initiated streams need a connection the relay does not keep open; the spec allows
    // a server to refuse them.
    return new Response(null, { status: 405, headers: { Allow: 'POST, DELETE', ...CORS_HEADERS } })
  }
  if (request.method !== 'POST' && request.method !== 'DELETE') {
    return new Response(null, { status: 405, headers: { Allow: 'POST, DELETE', ...CORS_HEADERS } })
  }
  const token = bearer(request)
  const holder = token ? await directoryOf(env).authenticateAgent(token) : null
  if (!holder) return unauthorized(origin, 'Sign in to Kalka to use this server.')
  const { user, agent } = holder
  const body = await request.text()
  if (body.length > MAX_REQUEST_BYTES) return refusal(body, 413, 'This request is too large.')
  const headers: Record<string, string> = {}
  for (const name of MCP_HEADERS) {
    const value = request.headers.get(name)
    if (value !== null) headers[name] = value
  }
  // Every request counts toward the minute; only tool calls count toward the week.
  const directory = directoryOf(env)
  const toolCalls = request.method === 'POST' ? toolCallCount(body) : 0
  const meter = await directory.meterAgent(user.id, toolCalls, agentLimits(env))
  if (meter.refused === 'rate') {
    return refusal(body, 429, RATE_LIMIT_MESSAGE, { data: { reason: 'rate_limit' }, headers: { 'Retry-After': '60' } })
  }
  if (meter.refused === 'weekly') {
    // Answered as JSON-RPC, with a 200: MCP clients show the message of an error they can read,
    // and many drop the body of a failed HTTP request.
    return refusal(body, 200, weeklyLimitMessage(meter.usage), { data: { reason: 'weekly_limit', ...meter.usage } })
  }
  const forwarded: RelayRequest = { method: request.method, path: MCP_PATH, headers, body, agent }
  const answer = await relayOf(env, user.id).forward(forwarded)
  if (answer.status === 503 || answer.status === 504) {
    // Kalka was not there to take the calls: they do not count.
    if (answer.status === 503 && toolCalls > 0) await directory.refundAgentCalls(user.id, toolCalls)
    if (answer.status === 504) return refusal(body, 504, 'Kalka did not answer in time.')
    // Without the app the server still says what Kalka offers, so agents and directories can
    // list the tools; a tool call answers that Kalka has to be opened.
    const headers = { ...CORS_HEADERS, 'Access-Control-Expose-Headers': MCP_EXPOSED, 'Cache-Control': 'no-store' }
    if (request.method === 'DELETE') return new Response(null, { status: 204, headers })
    return offlineAnswer(body, headers)
  }
  const out = new Headers({ ...CORS_HEADERS, 'Access-Control-Expose-Headers': MCP_EXPOSED, 'Cache-Control': 'no-store' })
  for (const name of ['content-type', 'mcp-session-id', 'mcp-protocol-version']) {
    const value = answer.headers[name]
    if (value) out.set(name, value)
  }
  return new Response(answer.base64 ? Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0)) : answer.body, {
    status: answer.status,
    headers: out
  })
}

/** Answers the routes remote agents use, or null for a path that is not one of them. */
export async function agentRoute(env: Env, request: Request, path: string): Promise<Response | null> {
  const method = request.method
  const origin = publicUrl(env, request)
  const directory = directoryOf(env)
  const isAgentPath =
    path === MCP_PATH ||
    path.startsWith(RESOURCE_METADATA) ||
    path.startsWith(SERVER_METADATA) ||
    path.startsWith('/oauth/') ||
    path.startsWith('/agents/') ||
    path.startsWith('/api/agents/') ||
    path === '/api/me/agents' ||
    path.startsWith('/api/me/agents/') ||
    path === '/api/me/devices' ||
    path.startsWith('/api/me/devices/')
  if (!isAgentPath) return null
  if (!remoteAgentsEnabled(env)) {
    return path.startsWith('/api/') ? json({ error: 'Remote agents are turned off on this server.' }, 404) : new Response('Not found', { status: 404 })
  }

  if (path.startsWith(RESOURCE_METADATA) && method === 'GET') {
    return json({ resource: `${origin}${MCP_PATH}`, resource_name: setting(env, 'KALKA_SERVER_NAME') ?? 'Kalka', authorization_servers: [origin], scopes_supported: ['mcp'], bearer_methods_supported: ['header'] })
  }
  if (path.startsWith(SERVER_METADATA) && method === 'GET') return json(metadata(origin))
  if (path === MCP_PATH) return mcp(env, request, origin)

  if (path === '/oauth/register' && method === 'POST') {
    await limit(env, `agent-register:${clientIp(request, env)}`, 20, 60 * MINUTE)
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), Registration), await request.text())
    if (!parsed.success) return oauthError('invalid_client_metadata', parsed.issues[0]?.message ?? 'Invalid registration.')
    const { client_name, redirect_uris, token_endpoint_auth_method } = parsed.output
    if (token_endpoint_auth_method && token_endpoint_auth_method !== 'none') {
      return oauthError('invalid_client_metadata', 'Only public clients (token_endpoint_auth_method "none") can register.')
    }
    if (!redirect_uris.every(isRedirectUri)) return oauthError('invalid_redirect_uri', 'A redirect URI is not allowed.')
    const client = await directory.registerAgentClient(client_name || 'An MCP client', redirect_uris)
    return new Response(
      JSON.stringify({
        client_id: client.id,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        client_id_issued_at: Math.floor(Date.now() / 1000)
      }),
      { status: 201, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS_HEADERS } }
    )
  }

  if (path === '/oauth/authorize' && method === 'GET') {
    const params = new URL(request.url).searchParams
    const client = await directory.agentClient(params.get('client_id') ?? '')
    const redirectUri = params.get('redirect_uri') ?? ''
    const serverName = setting(env, 'KALKA_SERVER_NAME') ?? 'Kalka'
    // Without a known client and one of its own redirect URIs, nothing may be sent anywhere.
    if (!client || !redirectMatches(client.redirectUris, redirectUri)) {
      return authorizePage(serverName, origin, { error: 'This sign-in link is not valid. Start again from your agent.' })
    }
    const state = params.get('state') ?? undefined
    const challenge = params.get('code_challenge') ?? ''
    if (params.get('response_type') !== 'code' || params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      return Response.redirect(withQuery(redirectUri, { error: 'invalid_request', error_description: 'PKCE with S256 is required.', state }), 302)
    }
    return authorizePage(serverName, origin, {
      clientId: client.id,
      clientName: client.name,
      redirectUri,
      codeChallenge: challenge,
      state,
      resource: params.get('resource') ?? undefined
    })
  }

  if (path === '/api/agents/authorize' && method === 'POST') {
    const user = await sessionUser(env, request)
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), Approval), await request.text())
    if (!parsed.success) throw new HttpError(400, 'Invalid request.')
    const { clientId, redirectUri, codeChallenge, state } = parsed.output
    const client = await directory.agentClient(clientId)
    if (!client || !redirectMatches(client.redirectUris, redirectUri)) throw new HttpError(400, 'This sign-in link is not valid.')
    const code = await directory.createAgentCode(JSON.stringify({ userId: user.id, clientId, redirectUri, challenge: codeChallenge }))
    return json({ redirect: withQuery(redirectUri, { code, state, iss: origin }) })
  }

  if (path === '/oauth/token' && method === 'POST') {
    const form = await fields(request)
    const clientId = form.client_id ?? ''
    if (form.grant_type === 'authorization_code') {
      const stored = await directory.takeAgentCode(form.code ?? '')
      const parsed = stored ? v.safeParse(v.pipe(v.string(), v.parseJson(), CodeValue), stored) : null
      if (!parsed?.success) return oauthError('invalid_grant', 'This code is invalid or has expired.')
      const code = parsed.output
      if (code.clientId !== clientId || code.redirectUri !== form.redirect_uri) {
        return oauthError('invalid_grant', 'This code was issued to another client.')
      }
      const verifier = form.code_verifier ?? ''
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !(await sameSecret(await challengeOf(verifier), code.challenge))) {
        return oauthError('invalid_grant', 'The code verifier does not match.')
      }
      const tokens = await directory.createAgentGrant(code.userId, clientId)
      return tokens ? tokenResponse(tokens) : oauthError('invalid_grant', 'This account cannot sign in.')
    }
    if (form.grant_type === 'refresh_token') {
      await limit(env, `agent-refresh:${clientIp(request, env)}`, 120, 15 * MINUTE)
      const tokens = await directory.refreshAgentGrant(clientId, form.refresh_token ?? '')
      return tokens ? tokenResponse(tokens) : oauthError('invalid_grant', 'This refresh token is invalid or has expired.')
    }
    return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token.')
  }

  // The app's side: a one-use ticket, then the WebSocket the relay keeps.
  if (path === '/api/agents/relay-ticket' && method === 'POST') {
    const user = await sessionUser(env, request)
    const { device } = v.parse(TicketRequest, await request.text())
    return json({ ticket: await directory.createRelayTicket(user.id, device) })
  }
  if (path === '/agents/relay' && method === 'GET') {
    const pass = await directory.consumeRelayTicket(new URL(request.url).searchParams.get('ticket') ?? '')
    if (!pass) return new Response('This ticket is invalid or has expired.', { status: 401 })
    const headers = new Headers(request.headers)
    headers.delete(DEVICE_HEADER)
    // Header values are Latin-1: a computer's name may be anything.
    if (pass.device) headers.set(DEVICE_HEADER, encodeURIComponent(JSON.stringify(pass.device)))
    return relayOf(env, pass.user.id).fetch(new Request(request, { headers }))
  }

  // The member's phone: the computers that are connected, and what it asks of one of them.
  if (path === '/api/me/devices' && method === 'GET') {
    const user = await sessionUser(env, request)
    return json({ devices: await relayOf(env, user.id).devices() })
  }
  const remote = /^\/api\/me\/devices\/([A-Za-z0-9_-]{16,64})(\/remote\/v1\/.*)$/.exec(path)
  if (remote?.[1] && remote[2]) {
    const user = await sessionUser(env, request)
    return phoneRequest(relayOf(env, user.id), request, user.id, remote[1], remote[2])
  }

  // Files a tool returned (screenshots, exports): their names are random, as on the computer.
  const asset = /^\/agents\/assets\/([A-Za-z0-9]{1,64})\/([a-f0-9]{32}\.[a-z0-9]{2,5})$/.exec(path)
  if (asset?.[1] && asset[2] && method === 'GET') {
    const answer = await relayOf(env, asset[1]).forward({ method: 'GET', path: `/assets/${asset[2]}`, headers: {}, body: '' })
    if (answer.status !== 200) return new Response('Not found', { status: 404 })
    return new Response(answer.base64 ? Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0)) : answer.body, {
      headers: {
        'Content-Type': answer.headers['content-type'] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  }

  if (path === '/api/me/agents' && method === 'GET') {
    const user = await sessionUser(env, request)
    return json({
      mcpUrl: `${origin}${MCP_PATH}`,
      connected: await relayOf(env, user.id).connected(),
      grants: await directory.listAgentGrants(user.id),
      // Tool calls this week, and what is left of the week's limit when the server sets one.
      usage: await directory.agentUsage(user.id, agentLimits(env))
    })
  }
  if (path === '/api/agents/usage' && method === 'GET') {
    const user = await sessionUser(env, request)
    if (user.role !== 'admin') throw new HttpError(403, 'Your role does not allow this.')
    const limits = agentLimits(env)
    return json({ limits, members: await directory.listAgentUsage(limits) })
  }
  const grant = /^\/api\/me\/agents\/([A-Za-z0-9]{1,64})$/.exec(path)
  if (grant?.[1] && method === 'DELETE') {
    const user = await sessionUser(env, request)
    if (!(await directory.revokeAgentGrant(user.id, grant[1]))) throw new HttpError(404, 'No such agent.')
    return json({ revoked: true })
  }
  return path.startsWith('/api/') ? json({ error: 'Not found.' }, 404) : new Response('Not found', { status: 404 })
}
