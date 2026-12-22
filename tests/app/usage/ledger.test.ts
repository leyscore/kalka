import { beforeEach, describe, expect, test } from 'bun:test'

import type { DiagnosticEvent } from '@/app/diagnostics'
import { useDiagnosticsSettings } from '@/app/diagnostics/settings'
import { dayOf } from '@/app/usage/days'
import { clearUsage, countEarlierUsage, countUsage, usageRows } from '@/app/usage/ledger'

const NOW = new Date(2026, 11, 22, 10).getTime()
const DAY = 24 * 60 * 60 * 1000
const used = { provider: 'openai', model: 'gpt', conversation: 'a' }

beforeEach(() => {
  clearUsage()
})

describe('the count of what the AI used', () => {
  test('one row a day for a model in a conversation', () => {
    countUsage({ ...used, input: 10, output: 2 }, NOW)
    countUsage({ ...used, input: 5, output: 1, replies: 1 }, NOW)
    countUsage({ ...used, conversation: 'b', input: 1 }, NOW)
    countUsage({ ...used, input: 1 }, NOW + DAY)
    expect(usageRows.value).toHaveLength(3)
    expect(usageRows.value[0]).toMatchObject({
      day: '2026-12-22',
      input: 15,
      output: 3,
      replies: 1
    })
    expect(usageRows.value[0]?.cost).toBeNull()
  })

  test('drops days older than three months', () => {
    countUsage({ ...used, input: 1 }, NOW - 91 * DAY)
    countUsage({ ...used, input: 1 }, NOW)
    expect(usageRows.value.map(({ day }) => day)).toEqual([dayOf(NOW)])
  })

  test('counts nothing while the person has it off', () => {
    const { usageEnabled } = useDiagnosticsSettings()
    usageEnabled.value = false
    countUsage({ ...used, input: 1 }, NOW)
    usageEnabled.value = true
    expect(usageRows.value).toHaveLength(0)
  })

  test('nothing cleared comes back from the diagnostics', () => {
    const step: DiagnosticEvent = {
      id: '1',
      timestamp: NOW,
      category: 'ai',
      level: 'info',
      name: 'model.step.completed',
      runId: 'run',
      attributes: { provider: 'openai', model: 'gpt', inputTokens: 3 }
    }
    countEarlierUsage([step])
    expect(usageRows.value).toHaveLength(0)
  })
})
