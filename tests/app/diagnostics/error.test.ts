import { describe, expect, test } from 'bun:test'

import {
  describeDiagnosticError,
  diagnosticErrorDetails,
  isInternalError
} from '@/app/diagnostics/error'

function failure(message: string, facts: Partial<Error> & Record<string, unknown> = {}): Error {
  return Object.assign(new Error(message), facts)
}

describe('the kind of an error', () => {
  test('is its name and code, never its words', () => {
    expect(describeDiagnosticError(failure('Plan for Ana', { code: 'ENOENT' }))).toEqual({
      errorName: 'Error',
      errorCode: 'ENOENT',
      retryable: null
    })
    expect(describeDiagnosticError('thrown text')).toEqual({
      errorName: 'UnknownError',
      errorCode: null,
      retryable: null
    })
  })

  test('is found in what an agent answers, bare or as a cause', () => {
    const answer = { code: -32603, message: 'Internal error' }
    expect(describeDiagnosticError(answer).errorName).toBe('JSONRPCError')
    const wrapped = new Error('No answer', { cause: answer })
    expect(describeDiagnosticError(wrapped).errorCode).toBe('-32603')
    expect(diagnosticErrorDetails(wrapped).message).toBe('No answer: Internal error')
  })

  test.each([
    [failure('', { status: 429 }), true],
    [failure('', { status: 503 }), true],
    [failure('', { status: 404 }), false],
    [new DOMException('Stopped', 'AbortError'), false],
    // The agent waits for the person to sign in.
    [{ code: -32000, message: 'Authentication required' }, false]
  ])('says whether trying again may help: %#', (error, retryable) => {
    expect(describeDiagnosticError(error).retryable).toBe(retryable)
  })
})

describe('the words of an error', () => {
  test('are scrubbed, in the message and in the stack', () => {
    const error = failure('GET https://api.dev/x?key=1 failed', {
      stack: 'Error\n    at load (/Users/ana/x.ts:1:1)'
    })
    expect(diagnosticErrorDetails(error)).toMatchObject({
      message: 'GET https://api.dev/x failed',
      stack: 'Error\n    at load (/Users/~/x.ts:1:1)'
    })
  })

  test('are left out where they may quote the conversation', () => {
    const said = 'Invalid prompt: draw a plan for Ana'
    for (const kind of [{ name: 'AI_InvalidPromptError' }, { responseBody: said }]) {
      const error = failure(said, { ...kind, stack: `Error: ${said}\n    at ask (chat.ts:4:2)` })
      expect(diagnosticErrorDetails(error)).toMatchObject({
        message: null,
        stack: 'Error: [redacted]\n    at ask (chat.ts:4:2)'
      })
    }
  })

  test('are cut short', () => {
    const { message, stack } = diagnosticErrorDetails(
      failure('so '.repeat(400), { stack: '    at frame (app.ts:1:1)\n'.repeat(60) })
    )
    expect(message).toHaveLength(500)
    expect(stack?.split('\n')).toHaveLength(25)
  })

  test('are there without a stack when something else than an error was thrown', () => {
    expect(diagnosticErrorDetails('thrown text')).toMatchObject({
      message: 'thrown text',
      stack: null
    })
    expect(diagnosticErrorDetails(undefined)).toMatchObject({ message: null, stack: null })
  })
})

test('a bug is an error JavaScript raised itself', () => {
  expect(
    [new TypeError('x'), new RangeError('x'), new Error('x'), 'x'].map(isInternalError)
  ).toEqual([true, true, false, false])
})
