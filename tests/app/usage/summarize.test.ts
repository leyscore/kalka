import { describe, expect, test } from 'bun:test'

import { lastDays } from '@/app/usage/days'
import type { UsageRow } from '@/app/usage/ledger'
import {
  groupUsage,
  onSubscription,
  totalUsage,
  usageByDay,
  type PriceOf
} from '@/app/usage/summarize'

const PRICE = { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 }
const priced: PriceOf = ({ model }) => (model === 'priced' ? PRICE : null)

function row(changes: Partial<UsageRow> = {}): UsageRow {
  return {
    day: '2026-12-22',
    provider: 'openai',
    model: 'priced',
    conversation: null,
    replies: 1,
    input: 1_000_000,
    output: 100_000,
    cacheRead: 0,
    cacheWrite: 0,
    cost: null,
    ...changes
  }
}

describe('what the AI used', () => {
  test('a cost is worked out from the price, with the cache at its own', () => {
    expect(totalUsage([row()], priced).cost).toBeCloseTo(3)
    expect(totalUsage([row({ cacheRead: 500_000 })], priced).cost).toBeCloseTo(2.1)
  })

  test('a cost the agent reported is kept, and an unknown one is not a zero', () => {
    const agent = row({ provider: 'acp:claude-code', cost: 0.4 })
    expect(totalUsage([agent], priced).cost).toBe(0.4)
    expect(totalUsage([row({ model: 'other' })], priced).cost).toBeNull()
    // A subscription is not billed by the token.
    expect(totalUsage([row({ provider: 'acp:codex' })], priced).cost).toBeNull()
  })

  test('images made with a ChatGPT plan are on a subscription, those of a key are not', () => {
    expect(onSubscription({ provider: 'chatgpt' })).toBe(true)
    expect(onSubscription({ provider: 'openrouter' })).toBe(false)
  })

  test('says how much was read from the cache, unless nothing was read', () => {
    expect(totalUsage([row({ cacheRead: 750_000 })], priced).cached).toBe(0.75)
    expect(totalUsage([], priced).cached).toBeNull()
  })

  test('groups come largest first, with their part of everything', () => {
    const rows = [
      row({ conversation: 'a', input: 100, output: 0 }),
      row({ conversation: 'b', input: 200, output: 0 }),
      row({ conversation: null, input: 100, output: 0 })
    ]
    const groups = groupUsage(rows, ({ conversation }) => conversation, priced)
    expect(groups.map(({ key, share }) => [key, share])).toEqual([
      ['b', 0.5],
      ['a', 0.25]
    ])
  })

  test('every day of the period has a bar, across a month and a change of the clock', () => {
    const days = lastDays(30, new Date(2026, 3, 5, 0, 30).getTime())
    expect(days).toHaveLength(30)
    expect(new Set(days).size).toBe(30)
    expect(days.at(0)).toBe('2026-03-07')
    expect(days.at(-1)).toBe('2026-04-05')
    const bars = usageByDay([row({ day: '2026-04-05', input: 5, output: 0 })], days)
    expect(bars.at(-1)?.tokens).toBe(5)
    expect(bars.at(0)?.tokens).toBe(0)
  })
})
