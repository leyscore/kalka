import { errorFacts, JSONRPC_AUTH_REQUIRED_CODE, type ErrorFacts } from '@/app/runtime/error'

import { REDACTED, scrubDiagnosticText } from './scrub'

export interface DiagnosticErrorInfo {
  errorName: string
  errorCode: string | null
  /** Whether the same request may work later; null when the error does not say. */
  retryable: boolean | null
}

export interface DiagnosticErrorDetails extends DiagnosticErrorInfo {
  message: string | null
  stack: string | null
}

const LONGEST_MESSAGE = 500
const LONGEST_STACK = 4000
const MOST_FRAMES = 25

/** Statuses that tell to come back: a request that timed out, or one too many. */
const TRANSIENT_STATUSES = new Set([408, 429])

function mayWorkLater(error: unknown, { code }: ErrorFacts): boolean | null {
  // An agent that wants the person to sign in keeps failing until they do.
  if (code === JSONRPC_AUTH_REQUIRED_CODE) return false
  if (!(error instanceof Error)) return null
  if (error.name === 'AbortError') return false
  const status = 'status' in error ? error.status : null
  if (typeof status !== 'number') return null
  return status >= 500 || TRANSIENT_STATUSES.has(status)
}

/**
 * What kind of error it is, without its words. It may be an Error, a JSON-RPC error object such
 * as an ACP agent's, or an Error with one of those as its `cause`.
 */
export function describeDiagnosticError(error: unknown): DiagnosticErrorInfo {
  const facts = errorFacts(error)
  return {
    errorName: facts.name,
    errorCode: facts.code?.toString() ?? null,
    retryable: mayWorkLater(error, facts)
  }
}

/**
 * Whether JavaScript itself raised the error, as in `x.map is not a function`: a bug, whose
 * message names code. An error thrown on purpose may quote what it was given.
 */
export function isInternalError(error: unknown): error is Error {
  return [TypeError, ReferenceError, RangeError].some((kind) => error instanceof kind)
}

/** Errors of the AI SDK and its providers quote prompts, replies and addresses. */
function mayQuoteTheConversation(error: Error): boolean {
  return error.name.startsWith('AI_') || 'responseBody' in error || 'requestBodyValues' in error
}

function safeStack(stack: string): string {
  const frames = scrubDiagnosticText(stack).split('\n', MOST_FRAMES)
  return frames.join('\n').slice(0, LONGEST_STACK)
}

/**
 * The kind of error and its words, scrubbed and cut short. One that may quote the conversation
 * loses its message, in its stack too: engines repeat it on the first line.
 */
export function diagnosticErrorDetails(error: unknown): DiagnosticErrorDetails {
  const info = describeDiagnosticError(error)
  const { messages, summary } = errorFacts(error)
  const said = messages.length > 0 ? scrubDiagnosticText(summary).slice(0, LONGEST_MESSAGE) : ''
  if (!(error instanceof Error)) return { ...info, message: said || null, stack: null }

  const quotes = mayQuoteTheConversation(error)
  const stack =
    quotes && error.message ? error.stack?.replaceAll(error.message, REDACTED) : error.stack
  return {
    ...info,
    message: quotes ? null : said || null,
    stack: stack ? safeStack(stack) : null
  }
}
