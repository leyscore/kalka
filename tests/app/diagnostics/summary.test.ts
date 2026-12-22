import { describe, expect, test } from 'bun:test'

import { diagnosticsMessages } from '@kalka/vue'

import { summarizeDiagnosticEvent, type DiagnosticEvent } from '@/app/diagnostics'
import { DIAGNOSTIC_EVENTS } from '@/app/diagnostics/catalog'

function row(
  name: string,
  attributes: DiagnosticEvent['attributes'] = {},
  more: Partial<DiagnosticEvent> = {}
) {
  return summarizeDiagnosticEvent(
    { id: '1', timestamp: 5, category: 'ai', level: 'info', name, attributes, ...more },
    diagnosticsMessages.get()
  )
}

const words = (...event: Parameters<typeof row>) => {
  const { label, detail } = row(...event)
  return [label, detail]
}

describe('an event in words', () => {
  test('a model step tells its tokens', () => {
    const step = { model: 'opus', inputTokens: 900, outputTokens: null }
    expect(words('model.step.completed', step)).toEqual([
      'Model step · opus',
      '900 in · ? out tokens'
    ])
  })

  test('a tool call tells how long it took, or what broke in Kalka', () => {
    const call = { tool: 'render', durationMs: 41.7, failed: false }
    expect(words('tool.completed', call)).toEqual(['Tool: render', '42 ms'])
    const failed = { ...call, failed: true, errorName: 'TypeError' }
    expect(words('tool.completed', failed)).toEqual(['Tool failed: render', '42 ms'])
    expect(words('tool.completed', { ...failed, message: 'x is null' })).toEqual([
      'Tool failed: render',
      'TypeError: x is null'
    ])
  })

  test('a failure tells the most it knows', () => {
    const label = 'AI chat failed'
    expect(words('chat.failed', { errorName: 'Error', message: 'Offline' })).toEqual([
      label,
      'Error: Offline'
    ])
    expect(words('chat.failed', { errorName: 'Error', errorCode: '5' })).toEqual([label, 'Error'])
    expect(words('chat.failed', { errorCode: '5' })).toEqual([label, '5'])
    expect(words('chat.failed')).toEqual([label, null])
  })

  test('an uncaught error is named in its label', () => {
    const error = { errorName: 'RangeError', message: 'Too deep' }
    expect(words('runtime.error', error)).toEqual(['Error: RangeError', 'Too deep'])
  })

  test('a preparation tells how it ended, and about how long it took', () => {
    const name = 'editor.preparation.finished'
    const facts = { kind: 'page-switch', durationBucket: 'under-100ms' }
    expect(words(name, { ...facts, outcome: 'completed' })).toEqual([
      'Switch page',
      'Completed · < 100 ms'
    ])
    const failed = { ...facts, outcome: 'failed', failureCode: 'read-failed' }
    expect(words(name, failed)[1]).toBe('Failed: read-failed · < 100 ms')
    const later = { kind: 'not-yet-known', durationBucket: 'days', outcome: 'cancelled' }
    expect(words(name, later)).toEqual(['not-yet-known', expect.stringContaining('days')])
  })

  test('every event Kalka records has a label, even when its facts are gone', () => {
    for (const name of Object.keys(DIAGNOSTIC_EVENTS)) {
      expect(row(name).label).not.toBe(name)
      expect(row(name).label).not.toBe('')
    }
  })

  test('one that Kalka no longer records keeps its name', () => {
    expect(words('sync.finished', { took: 3 })).toEqual(['sync.finished', null])
    expect(words('toString')).toEqual(['toString', null])
  })
})

test('a row unfolds to every fact there is, the stack apart', () => {
  const facts = { errorName: 'Error', retryable: false, stack: 'Error\n    at x', info: null }
  const { fields, stack } = row('runtime.error', facts, { runId: 'run', durationMs: 0 })
  expect(fields).toEqual([
    ['errorName', 'Error'],
    ['retryable', 'false'],
    ['durationMs', '0'],
    ['runId', 'run']
  ])
  expect(stack).toBe('Error\n    at x')
})
