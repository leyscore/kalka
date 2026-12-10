import { decode } from 'js-base64'
import * as v from 'valibot'

import { createPKCEFlow, randomURLToken, type PKCEFlow } from '@/app/runtime/pkce'

/**
 * Sign in with ChatGPT, written from OpenAI's public documentation: an OAuth authorization code
 * flow with PKCE whose tokens spend the person's ChatGPT plan instead of an API key's credits.
 * OpenAI offers it to open-source apps that run on the person's machine, so only the desktop app
 * uses it.
 */
const CHATGPT_ISSUER = 'https://auth.openai.com'
export const CHATGPT_AUTHORIZE_URL = `${CHATGPT_ISSUER}/api/accounts/authorize`
export const CHATGPT_TOKEN_URL = `${CHATGPT_ISSUER}/api/accounts/oauth/token`
export const CHATGPT_DISCOVERY_URL = `${CHATGPT_ISSUER}/.well-known/openid-configuration`
/** The API the tokens are for; requests to it carry the access token. */
export const CHATGPT_RESOURCE = 'https://api.openai.com/v1'
/** Where a person sees and limits what Kalka spends of their plan. */
export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'
/** Sent in place of a client id the first time; the redirect answers with the one issued. */
const CHATGPT_DYNAMIC_CLIENT_ID = 'dynamic_agent_client'
const CHATGPT_SCOPE =
  'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
/** An access token counts as expired this long before it does, to cover the request's trip. */
const EXPIRY_MARGIN_MS = 60_000
const DEFAULT_TOKEN_LIFETIME_S = 3600

export interface ChatGPTAccount {
  /** The account's stable identifier, from the ID token's `sub`. */
  id: string
  email: string
}

/** What a sign-in leaves in the credential store, in place of an API key. */
export interface ChatGPTSession {
  /** The client id OpenAI issued to this installation for this account. */
  clientId: string
  accessToken: string
  /** Replaced by a new one each time it is used. */
  refreshToken: string
  /** When the access token stops working, in epoch milliseconds. */
  expiresAt: number
  account: ChatGPTAccount
}

/** One sign-in attempt: the PKCE flow plus the nonce the ID token must repeat. */
export interface ChatGPTFlow extends PKCEFlow {
  nonce: string
}

export async function createChatGPTFlow(): Promise<ChatGPTFlow> {
  return { ...(await createPKCEFlow()), nonce: randomURLToken(16) }
}

/** A stable name for this installation, which OpenAI ties its registration to. */
export function createChatGPTHostID(): string {
  return `urn:uuid:${crypto.randomUUID()}`
}

export interface ChatGPTAuthorizationOptions {
  /** A loopback address on 127.0.0.1; its path must never change between sign-ins. */
  redirectURL: string
  flow: ChatGPTFlow
  hostID: string
  /** The app's name, shown to the person when they approve it. */
  appName: string
}

export function chatGPTAuthorizationURL(options: ChatGPTAuthorizationOptions): string {
  const url = new URL(CHATGPT_AUTHORIZE_URL)
  url.search = new URLSearchParams({
    client_id: CHATGPT_DYNAMIC_CLIENT_ID,
    agent_name_hint: options.appName,
    ext_agent_host_id: options.hostID,
    response_type: 'code',
    redirect_uri: options.redirectURL,
    scope: CHATGPT_SCOPE,
    resource: CHATGPT_RESOURCE,
    state: options.flow.state,
    nonce: options.flow.nonce,
    code_challenge_method: 'S256',
    code_challenge: options.flow.challenge
  }).toString()
  return url.href
}

/** What the redirect to the loopback address carries. */
export const ChatGPTCallbackSchema = v.object({
  code: v.optional(v.string()),
  state: v.optional(v.string()),
  error: v.optional(v.string()),
  client_id: v.optional(v.string())
})

export type ChatGPTCallback = v.InferOutput<typeof ChatGPTCallbackSchema>

export type ChatGPTCallbackResult =
  | { ok: true; code: string; clientId: string }
  | { ok: false; reason: 'cancelled' | 'expired' | 'failed' }

/**
 * Accepts only the redirect for this attempt. OpenAI may leave the client id out when this
 * installation is already registered, in which case the one it issued before still applies.
 */
export function parseChatGPTCallback(
  callback: ChatGPTCallback,
  flow: Pick<ChatGPTFlow, 'state'>,
  knownClientId?: string
): ChatGPTCallbackResult {
  if (callback.error === 'timeout') return { ok: false, reason: 'expired' }
  if (callback.error === 'access_denied') return { ok: false, reason: 'cancelled' }
  const clientId = callback.client_id || knownClientId
  if (callback.error || !callback.code || !clientId) return { ok: false, reason: 'failed' }
  if (callback.state !== flow.state) return { ok: false, reason: 'failed' }
  return { ok: true, code: callback.code, clientId }
}

const TokenResponseSchema = v.object({
  access_token: v.string(),
  refresh_token: v.optional(v.string()),
  id_token: v.optional(v.string()),
  expires_in: v.optional(v.number())
})

const IDTokenClaimsJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    iss: v.string(),
    aud: v.union([v.string(), v.array(v.string())]),
    exp: v.number(),
    sub: v.string(),
    nonce: v.optional(v.string()),
    email: v.optional(v.string())
  })
)

const TokenErrorSchema = v.object({
  error: v.optional(v.union([v.string(), v.object({ code: v.optional(v.string()) })])),
  code: v.optional(v.string())
})

/** Refresh answers that mean the sign-in is over and the person must sign in again. */
const SIGNED_OUT_CODES = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused'
])

/** A token request OpenAI refused. `signedOut` means only signing in again fixes it. */
export class ChatGPTTokenError extends Error {
  /** Read by the chat as an authentication failure, which offers to reconnect. */
  readonly statusCode: number
  constructor(
    status: number,
    readonly code: string | null,
    readonly signedOut: boolean
  ) {
    super(`ChatGPT sign-in failed with status ${status}${code ? ` (${code})` : ''}`)
    this.name = 'ChatGPTTokenError'
    this.statusCode = signedOut ? 401 : status
  }
}

function tokenErrorCode(body: unknown): string | null {
  const parsed = v.safeParse(TokenErrorSchema, body)
  if (!parsed.success) return null
  const { error, code } = parsed.output
  if (typeof error === 'string') return error
  return error?.code ?? code ?? null
}

async function requestTokens(
  fields: Record<string, string>,
  fetchImpl: typeof fetch
): Promise<v.InferOutput<typeof TokenResponseSchema>> {
  const response = await fetchImpl(CHATGPT_TOKEN_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json'
    },
    body: new URLSearchParams(fields).toString()
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const code = tokenErrorCode(body)
    throw new ChatGPTTokenError(response.status, code, code !== null && SIGNED_OUT_CODES.has(code))
  }
  const parsed = v.safeParse(TokenResponseSchema, body)
  if (!parsed.success) throw new ChatGPTTokenError(response.status, 'invalid_response', false)
  return parsed.output
}

function expiry(expiresIn: number | undefined, now: number): number {
  return now + (expiresIn ?? DEFAULT_TOKEN_LIFETIME_S) * 1000
}

/**
 * Reads the account from an ID token after checking it was issued by OpenAI, to this client, for
 * this attempt, and has not expired. The token comes straight from OpenAI's token endpoint over
 * TLS, which OpenID Connect accepts in place of checking its signature (Core 3.1.3.7).
 */
export function readChatGPTIDToken(
  token: string,
  expected: { clientId: string; nonce: string; now: number }
): ChatGPTAccount | null {
  const payload = token.split('.')[1]
  if (!payload) return null
  let text: string
  try {
    text = decode(payload)
  } catch {
    return null
  }
  const parsed = v.safeParse(IDTokenClaimsJSON, text)
  if (!parsed.success) return null
  const claims = parsed.output
  const audiences = typeof claims.aud === 'string' ? [claims.aud] : claims.aud
  if (claims.iss !== CHATGPT_ISSUER || !audiences.includes(expected.clientId)) return null
  if (claims.nonce !== expected.nonce || claims.exp * 1000 <= expected.now) return null
  return { id: claims.sub, email: claims.email ?? '' }
}

export interface ChatGPTCodeExchange {
  code: string
  clientId: string
  redirectURL: string
  flow: Pick<ChatGPTFlow, 'verifier' | 'nonce'>
}

/** Trades the authorization code for a session. There is no client secret. */
export async function exchangeChatGPTCode(
  exchange: ChatGPTCodeExchange,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<ChatGPTSession> {
  const tokens = await requestTokens(
    {
      grant_type: 'authorization_code',
      client_id: exchange.clientId,
      code: exchange.code,
      code_verifier: exchange.flow.verifier,
      redirect_uri: exchange.redirectURL,
      resource: CHATGPT_RESOURCE
    },
    fetchImpl
  )
  const account = tokens.id_token
    ? readChatGPTIDToken(tokens.id_token, {
        clientId: exchange.clientId,
        nonce: exchange.flow.nonce,
        now
      })
    : null
  if (!account || !tokens.refresh_token) {
    throw new ChatGPTTokenError(200, 'invalid_response', false)
  }
  return {
    clientId: exchange.clientId,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: expiry(tokens.expires_in, now),
    account
  }
}

export function chatGPTSessionExpired(session: ChatGPTSession, now = Date.now()): boolean {
  return session.expiresAt - EXPIRY_MARGIN_MS <= now
}

/**
 * Renews the access token. The refresh token is replaced each time, so the result must be saved
 * before it is used and two refreshes must never run at once.
 */
export async function refreshChatGPTSession(
  session: ChatGPTSession,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<ChatGPTSession> {
  const tokens = await requestTokens(
    {
      grant_type: 'refresh_token',
      client_id: session.clientId,
      refresh_token: session.refreshToken,
      resource: CHATGPT_RESOURCE
    },
    fetchImpl
  )
  return {
    ...session,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: expiry(tokens.expires_in, now)
  }
}

const DiscoverySchema = v.object({ revocation_endpoint: v.string() })

/** Ends the session at OpenAI. Signing out locally does not wait on it succeeding. */
export async function revokeChatGPTSession(
  session: ChatGPTSession,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const discovery = await fetchImpl(CHATGPT_DISCOVERY_URL, {
    headers: { accept: 'application/json' }
  })
  const parsed = v.safeParse(DiscoverySchema, await discovery.json().catch(() => null))
  if (!parsed.success || !parsed.output.revocation_endpoint.startsWith(`${CHATGPT_ISSUER}/`)) return
  await fetchImpl(parsed.output.revocation_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      token: session.refreshToken,
      token_type_hint: 'refresh_token',
      client_id: session.clientId
    }).toString()
  })
}

/** Marks a stored credential as a ChatGPT session rather than an API key. */
const SESSION_PREFIX = 'chatgpt-session:'

const SessionJSON = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    clientId: v.string(),
    accessToken: v.string(),
    refreshToken: v.string(),
    expiresAt: v.number(),
    account: v.object({ id: v.string(), email: v.string() })
  })
)

export function serializeChatGPTSession(session: ChatGPTSession): string {
  return SESSION_PREFIX + JSON.stringify(session)
}

/** The session a stored credential holds, or null when it is an API key. */
export function parseChatGPTSession(credential: string): ChatGPTSession | null {
  if (!credential.startsWith(SESSION_PREFIX)) return null
  const parsed = v.safeParse(SessionJSON, credential.slice(SESSION_PREFIX.length))
  return parsed.success ? parsed.output : null
}
