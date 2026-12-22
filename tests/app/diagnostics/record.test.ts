import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { diagnostics, recordFailure, recordPreparationOutcome } from '@/app/diagnostics'
import {
  recordChatCompleted,
  recordChatFailed,
  recordChatStopped,
  recordModelStepCompleted,
  recordToolCompleted
} from '@/app/diagnostics/events/ai'
import { durationBucket } from '@/app/diagnostics/events/preparation'
import { useDiagnosticsSettings } from '@/app/diagnostics/settings'
import { EDITOR_PREPARATION_KINDS } from '@/app/editor/preparation/types'

const settings = useDiagnosticsSettings()

beforeEach(() => diagnostics.clear())

const names = async () => (await diagnostics.list()).map(({ name }) => name).toSorted()

const step = {
  provider: 'anthropic',
  model: 'opus',
  inputTokens: 10,
  outputTokens: 2,
  cacheReadTokens: null,
  cacheWriteTokens: null
}
const call = { tool: 'render', durationMs: 12, mutates: true, failed: true }

describe('what is written down', () => {
  test('is tied to the conversation and the reply it is about', async () => {
    const context = { sessionId: 'conversation', runId: 'reply' }
    recordModelStepCompleted(step, context)
    recordToolCompleted({ ...call, failed: false }, context)
    recordChatCompleted({ finishReason: 'stop' }, context)
    recordChatStopped(context)
    recordChatFailed({ errorName: 'Error' }, context)
    const events = await diagnostics.list()
    expect(events).toHaveLength(5)
    for (const event of events) expect(event).toMatchObject({ category: 'ai', ...context })
  })

  test('never holds more than the facts the event is known by', async () => {
    const asked = { ...step, prompt: 'Draw a plan for Ana' }
    recordModelStepCompleted(asked)
    expect((await diagnostics.list())[0].attributes).toEqual(step)
    expect(await diagnostics.export()).not.toContain('Ana')
  })

  test('is nothing at all when the facts are not as expected', async () => {
    const warned = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      recordToolCompleted({ ...call, durationMs: Number.NaN })
      expect(await diagnostics.list()).toEqual([])
      expect(warned).toHaveBeenCalledTimes(1)
    } finally {
      warned.mockRestore()
    }
  })

  test('is up to the person', async () => {
    settings.usageEnabled.value = false
    try {
      recordModelStepCompleted(step)
      recordChatStopped()
      settings.diagnosticsEnabled.value = false
      recordChatCompleted({ finishReason: null })
      expect(await names()).toEqual(['chat.stopped'])
    } finally {
      settings.diagnosticsEnabled.value = true
      settings.usageEnabled.value = true
    }
  })
})

describe('a failure', () => {
  test('says what was being done and the kind of error', async () => {
    const refused = Object.assign(new Error('Ana’s plan'), { status: 500, code: 'E1' })
    recordFailure('storage.operation.failed', { operation: 'upload' }, refused)
    const [event] = await diagnostics.list()
    expect(event).toMatchObject({ category: 'storage', level: 'error' })
    expect(event.attributes).toEqual({
      operation: 'upload',
      errorName: 'Error',
      errorCode: 'E1',
      retryable: true
    })
  })
})

describe('a tool call that failed', () => {
  async function recorded(thrown?: unknown) {
    recordToolCompleted(call, {}, thrown)
    const [{ level, attributes }] = await diagnostics.list()
    return { level, attributes }
  }

  test('is an error with its words when Kalka broke', async () => {
    const { level, attributes } = await recorded(new TypeError('x.map is not a function'))
    expect(level).toBe('error')
    expect(attributes).toMatchObject({
      errorName: 'TypeError',
      message: 'x.map is not a function',
      stack: expect.stringContaining('TypeError')
    })
  })

  test('is a warning without them when the model called it wrongly', async () => {
    const quoted = await recorded(new Error('No layer named "Ana"'))
    expect(quoted).toEqual({ level: 'warning', attributes: { ...call, errorName: 'Error' } })
  })

  test('has no error to name when the tool only answered with one', async () => {
    expect(await recorded()).toEqual({ level: 'warning', attributes: call })
  })
})

describe('a preparation', () => {
  test.each([
    [0, 'under-100ms'],
    [100, '100ms-1s'],
    [999, '100ms-1s'],
    [1000, '1s-5s'],
    [5000, '5s-30s'],
    [30_000, 'over-30s']
  ] as const)('of %d ms is one of %s', (durationMs, bucket) => {
    expect(durationBucket(durationMs)).toBe(bucket)
  })

  test('of any kind is written down, an error when it failed', async () => {
    const ended = { cancellationReason: null, terminalPhase: 'decoding', durationMs: 250 } as const
    for (const kind of EDITOR_PREPARATION_KINDS) {
      recordPreparationOutcome({ ...ended, kind, outcome: 'completed', failureCode: null })
    }
    recordPreparationOutcome({
      ...ended,
      kind: 'document-open',
      outcome: 'failed',
      failureCode: 'decode-failed'
    })
    const events = await diagnostics.list()
    expect(events).toHaveLength(EDITOR_PREPARATION_KINDS.length + 1)
    const failed = events.filter(({ level }) => level === 'error')
    expect(failed.map(({ attributes }) => attributes)).toEqual([
      {
        kind: 'document-open',
        outcome: 'failed',
        cancellationReason: null,
        failureCode: 'decode-failed',
        terminalPhase: 'decoding',
        durationBucket: '100ms-1s'
      }
    ])
  })
})
