import { describe, expect, test } from 'bun:test'

import { toolCallState } from '@/app/ai/chat/tool-calls/state'

const answered = (output: unknown) => toolCallState({ state: 'output-available', output })

describe('toolCallState', () => {
  test('a call without an answer is pending', () => {
    expect(toolCallState({ state: 'input-streaming' })).toBe('pending')
    expect(toolCallState({ state: 'input-available' })).toBe('pending')
  })

  test('a call that failed or was refused is an error, whatever its output', () => {
    expect(toolCallState({ state: 'output-error', output: { content: [] } })).toBe('error')
    expect(toolCallState({ state: 'output-denied' })).toBe('error')
  })

  test('an answer is done unless it says it failed', () => {
    expect(answered({ applied: 1 })).toBe('done')
    expect(answered({ content: [] })).toBe('done')
    expect(answered({ error: 'Patch does not apply' })).toBe('error')
  })

  test('an MCP answer fails only when isError is true or it carries an error', () => {
    expect(answered({ content: [{ type: 'text', text: 'ok' }] })).toBe('done')
    expect(answered({ content: [], isError: false })).toBe('done')
    expect(answered({ content: [], isError: true })).toBe('error')
    expect(answered({ isError: true })).toBe('error')
    expect(answered({ content: [], error: 'failed' })).toBe('error')
  })

  test('an ACP answer with an empty error field stays done', () => {
    const result = { content: [], structuredContent: { id: '1:2' } }
    for (const error of [null, undefined, false, '', '  ']) {
      expect(answered({ result, error })).toBe('done')
    }
  })

  test('an ACP answer shows a lost connection and a tool that failed over a good one', () => {
    expect(answered({ result: null, error: { message: 'Disconnected' } })).toBe('error')
    expect(answered({ result: { isError: true, content: [] }, error: null })).toBe('error')
  })
})
