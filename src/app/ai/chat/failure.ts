import { APICallError, StreamProviderError } from 'ai'

import { errorFacts, JSONRPC_AUTH_REQUIRED_CODE } from '@/app/runtime/error'

const NO_CREDIT =
  /insufficient[ _](credit|balance|quota)|credit balance|no credits|out of credits?|payment required|quota exceeded|exceeded your current quota|billing quota|top[ -]up/

/** What an error says when its status does not tell, the most specific reason first. */
const TELLING_WORDS = [
  ['agent-exited', /exited unexpectedly/],
  ['insufficient-credit', NO_CREDIT],
  ['rate-limit', /rate limit|too many requests/],
  ['model-not-found', /model not found|unknown model/],
  // The last three are what Node, Chromium and Kalka say of an answer cut on its way.
  [
    'network',
    /failed to fetch|network|cors|connection|econnreset|terminated|net::err_|sent nothing for/
  ]
] as const

export type AIChatFailureReason =
  | (typeof TELLING_WORDS)[number][0]
  | 'authentication'
  | 'forbidden'
  | 'output-limit'
  | 'request-failed'

export type AIChatFailure = {
  reason: AIChatFailureReason
  /** The error in its own words. */
  detail?: string
  statusCode?: number
  /** The error's own code, such as an ACP agent's JSON-RPC code. */
  code?: string | number
  retryable?: boolean
}

/** What each HTTP status means, whatever the provider writes with it. */
const STATUS_REASONS = new Map<number, AIChatFailureReason>([
  [401, 'authentication'],
  [402, 'insufficient-credit'],
  [403, 'forbidden'],
  [404, 'model-not-found'],
  [408, 'network'],
  [429, 'rate-limit']
])

/** What providers and coding agents say when a key, token, or sign-in no longer works. */
const AUTHENTICATION_PHRASES = [
  'failed to authenticate',
  'authentication required',
  'authentication failed',
  'authentication_error',
  'not authenticated',
  'unauthenticated',
  'unauthorized',
  'invalid x-api-key',
  'invalid api key',
  'invalid_api_key',
  'incorrect api key',
  'session expired',
  'token expired',
  'token has expired',
  'oauth session',
  'oauth token',
  'please run /login',
  'not logged in',
  'login required',
  'please log in'
]

/** Where the SDKs and agents put an error's HTTP status, the most explicit field first. */
const STATUS_FIELDS = ['statusCode', 'status', 'responseStatusCode', 'responseStatus', 'code']

const MAX_CAUSE_DEPTH = 4

/** Whether `text` holds one of `phrases`. */
export function mentions(text: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => text.includes(phrase))
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined
}

/** HTTP statuses only: a JSON-RPC code such as -32000 is not one. */
function httpStatus(value: unknown): number | null {
  const numeric = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof numeric === 'number' && numeric >= 100 && numeric < 600 ? numeric : null
}

function ownStatus(error: unknown): number | null {
  if (APICallError.isInstance(error)) return error.statusCode ?? null
  for (const name of STATUS_FIELDS) {
    const status = httpStatus(field(error, name))
    if (status !== null) return status
  }
  return httpStatus(field(field(error, 'response'), 'status'))
}

/** The HTTP status of the error or of the first cause that has one. */
export function providerErrorStatus(error: unknown): number | null {
  let current = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current != null; depth++) {
    const status = ownStatus(current)
    if (status !== null) return status
    current = field(current, 'cause')
  }
  return null
}

/** An error's status, code and words, read once for every question asked about it. */
function describe(error: unknown) {
  const { code, summary, messages } = errorFacts(error)
  const text = messages.join('\n').toLowerCase()
  return { status: providerErrorStatus(error), code, summary, text }
}

type ErrorDescription = ReturnType<typeof describe>

function needsSignIn({ status, code, text }: ErrorDescription): boolean {
  if (status === 401 || code === JSONRPC_AUTH_REQUIRED_CODE) return true
  if (mentions(text, AUTHENTICATION_PHRASES)) return true
  return (
    mentions(text, ['expired', 'invalid', 'authentication']) &&
    mentions(text, ['key', 'token', 'credential'])
  )
}

function reasonOf(description: ErrorDescription): AIChatFailureReason {
  // A 403 that says the sign-in expired is a sign-in to renew, not a model the key cannot use.
  if (needsSignIn(description)) return 'authentication'
  const { status, text } = description
  // OpenAI answers 429 both when asked too often and when the account has nothing left.
  if (status === 429 && NO_CREDIT.test(text)) return 'insufficient-credit'
  const told = status === null ? undefined : STATUS_REASONS.get(status)
  if (told) return told
  return TELLING_WORDS.find(([, words]) => words.test(text))?.[0] ?? 'request-failed'
}

/** A key, token, or agent sign-in that must be renewed before asking again can work. */
export function isAuthenticationError(error: unknown): boolean {
  return needsSignIn(describe(error))
}

export function isInsufficientCreditError(error: unknown): boolean {
  const { status, text } = describe(error)
  return status === 402 || NO_CREDIT.test(text)
}

export function classifyAIChatFinish(finishReason?: string): AIChatFailure | null {
  return finishReason === 'length' ? { reason: 'output-limit' } : null
}

function retryable(error: unknown, reason: AIChatFailureReason): boolean | undefined {
  if (reason === 'authentication') return false
  // The SDK wraps a refused request in one error class, and a stream that breaks later in another.
  const fromProvider = APICallError.isInstance(error) || StreamProviderError.isInstance(error)
  return fromProvider ? error.isRetryable : undefined
}

export function classifyAIChatError(error: unknown): AIChatFailure {
  const description = describe(error)
  const reason = reasonOf(description)
  return {
    reason,
    detail: description.summary,
    statusCode: description.status ?? undefined,
    code: description.code ?? undefined,
    retryable: retryable(error, reason)
  }
}

/**
 * Asking again cannot work until the key, token, or agent sign-in is renewed. A 403 counts:
 * reconnecting, or replacing the key in Settings, is also what fixes a key without access.
 */
export function needsReconnect(failure: AIChatFailure | null | undefined): boolean {
  return failure?.reason === 'authentication' || failure?.reason === 'forbidden'
}
