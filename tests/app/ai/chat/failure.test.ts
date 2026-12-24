import { describe, expect, test } from 'bun:test'

import { APICallError, StreamProviderError } from 'ai'

import { AgentExitedError } from '@/app/ai/agents/exited'
import {
  classifyAIChatError,
  classifyAIChatFinish,
  isAuthenticationError,
  isInsufficientCreditError,
  needsReconnect,
  type AIChatFailureReason
} from '@/app/ai/chat/failure'

/** A provider that refused the request with an HTTP status. */
const refused = (statusCode: number, message: string) =>
  new APICallError({
    statusCode,
    message,
    requestBodyValues: {},
    url: 'https://provider.example/v1/chat'
  })

const reasonFor = (error: unknown) => classifyAIChatError(error).reason

describe('why a request failed', () => {
  test.each<[number, string, AIChatFailureReason, boolean]>([
    [401, 'API key expired.', 'authentication', false],
    [403, 'Forbidden', 'forbidden', false],
    [404, 'Model not found', 'model-not-found', false],
    [429, 'Too many requests', 'rate-limit', true],
    [429, 'You exceeded your current quota.', 'insufficient-credit', true]
  ])('a %d says it: %s', (statusCode, message, reason, retryable) => {
    const failure = classifyAIChatError(refused(statusCode, message))
    expect(failure).toMatchObject({ reason, statusCode, retryable })
  })

  test('is read the same once the reply had started', () => {
    const interrupted = { statusCode: 429, message: 'Too many requests', isRetryable: true }
    const failure = classifyAIChatError(new StreamProviderError(interrupted))
    expect(failure).toMatchObject({ reason: 'rate-limit', statusCode: 429, retryable: true })
  })

  test('is found in the error behind the one thrown', () => {
    const thrown = new Error('Request failed', { cause: { status: 401 } })
    expect(classifyAIChatError(thrown)).toMatchObject({ reason: 'authentication', statusCode: 401 })
  })

  test.each<[string, AIChatFailureReason]>([
    ['API key expired.', 'authentication'],
    ['Invalid API key.', 'authentication'],
    ['Failed to fetch provider', 'network'],
    ['terminated', 'network'],
    ['net::ERR_INCOMPLETE_CHUNKED_ENCODING', 'network'],
    ['The server sent nothing for 300 seconds', 'network'],
    ['Payment required', 'insufficient-credit'],
    ['You have no credits remaining.', 'insufficient-credit'],
    ['Agent process exited unexpectedly.', 'agent-exited'],
    ['Provider unavailable', 'request-failed']
  ])('without a status its words tell, and are kept: %s', (message, reason) => {
    expect(classifyAIChatError(new Error(message))).toMatchObject({ reason, detail: message })
  })

  test('an agent whose process ended is named as such', () => {
    expect(reasonFor(new AgentExitedError())).toBe('agent-exited')
  })

  test('an error that is a plain object is told in its words, never as [object Object]', () => {
    const data = { details: 'Query closed before response received' }
    const failure = classifyAIChatError({ code: -32603, message: 'Internal error', data })
    expect(failure.reason).toBe('request-failed')
    expect(failure.detail).toContain(data.details)
    expect(failure.detail).not.toContain('[object Object]')
  })
})

test('an account out of credit is not one asking too often', () => {
  const outOfCredit = [
    { statusCode: 402 },
    new Error('Insufficient balance. Please top up.'),
    new Error('Quota exceeded for this account')
  ]
  expect(outOfCredit.filter(isInsufficientCreditError)).toEqual(outOfCredit)
  expect(isInsufficientCreditError(new Error('Rate limit reached'))).toBe(false)
})

test('only a reply cut at the output limit ended badly', () => {
  expect(classifyAIChatFinish('length')).toEqual({ reason: 'output-limit' })
  expect(classifyAIChatFinish('stop')).toBeNull()
})

describe('a sign-in or key that stopped working', () => {
  const EXPIRED_TOKEN = {
    type: 'error',
    error: { type: 'authentication_error', message: 'OAuth token has expired.' }
  }
  const BAD_KEY = {
    type: 'error',
    error: { type: 'authentication_error', message: 'invalid x-api-key' }
  }

  test.each([
    'Failed to authenticate: OAuth session expired and could not be refreshed',
    `Failed to authenticate. API Error: 401 ${JSON.stringify(EXPIRED_TOKEN)}`,
    'invalid x-api-key',
    'Invalid API key · Please run /login',
    JSON.stringify(BAD_KEY)
  ])('is recognized in %s', (message) => {
    const error = new Error(message)
    expect(isAuthenticationError(error)).toBe(true)
    expect(classifyAIChatError(error)).toMatchObject({ reason: 'authentication', retryable: false })
  })

  test.each(['Rate limit reached', 'Model not found'])('is not what %s means', (message) => {
    expect(isAuthenticationError(new Error(message))).toBe(false)
  })

  test('is recognized in an ACP agent’s own code, which is no HTTP status', () => {
    const answer = { code: -32000, message: 'Authentication required' }
    const failure = classifyAIChatError(answer)
    expect(failure).toMatchObject({
      reason: 'authentication',
      retryable: false,
      code: answer.code,
      detail: answer.message
    })
    expect(failure.statusCode).toBeUndefined()

    const thrown = new Error('The agent did not start', { cause: answer })
    expect(classifyAIChatError(thrown)).toMatchObject({ reason: 'authentication', code: -32000 })
  })

  test('and a key without access are what Reconnect can fix', () => {
    const fixable = [new Error('invalid x-api-key'), refused(403, 'Forbidden')]
    const others = [new Error('Rate limit reached'), new Error('Provider unavailable')]
    const offersReconnect = (error: Error) => needsReconnect(classifyAIChatError(error))
    expect(fixable.map(offersReconnect)).toEqual([true, true])
    expect(others.map(offersReconnect)).toEqual([false, false])
    expect(needsReconnect(null)).toBe(false)
  })
})
