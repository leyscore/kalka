import { useLocalStorage } from '@vueuse/core'
import { attempt } from 'es-toolkit'
import * as v from 'valibot'
import { computed } from 'vue'

import { isUsageEnabled } from '@/app/diagnostics/settings'
import type { DiagnosticEvent } from '@/app/diagnostics/types'

import { DAY_MS, dayOf } from './days'

/** How long a day's counts are kept. */
const KEPT_DAYS = 90

const count = v.fallback(v.pipe(v.number(), v.minValue(0)), 0)
const Row = v.object({
  /** The person's own calendar day, `2026-12-22`. */
  day: v.string(),
  provider: v.string(),
  model: v.string(),
  /** The conversation it was for; null for named agents, whose chats are not saved. */
  conversation: v.nullable(v.string()),
  replies: count,
  /** Everything read, what came from the provider's cache included. */
  input: count,
  output: count,
  cacheRead: count,
  cacheWrite: count,
  /** In US dollars, as the agent reported it; null when nobody did. */
  cost: v.nullable(v.number())
})
export type UsageRow = v.InferOutput<typeof Row>

const Ledger = v.object({
  /** When counting began here, in milliseconds. */
  since: v.nullable(v.number()),
  /** The older events of the diagnostics were counted too. */
  seeded: v.boolean(),
  rows: v.pipe(
    v.array(v.unknown()),
    v.transform((rows) => rows.filter((row) => v.is(Row, row)))
  )
})
type LedgerData = v.InferOutput<typeof Ledger>

const empty = (): LedgerData => ({ since: null, seeded: false, rows: [] })

/**
 * What the AI used on this device, one row for each day, model and conversation. It holds counts
 * only, never what was said, and outlives the diagnostics, which keep the latest events alone.
 */
const ledger = useLocalStorage<LedgerData>('kalka:usage:v1', empty(), {
  serializer: {
    read(text) {
      const [, stored] = attempt((): unknown => JSON.parse(text))
      const parsed = v.safeParse(Ledger, stored)
      return parsed.success ? parsed.output : empty()
    },
    write: (data) => JSON.stringify(data)
  }
})

export const usageRows = computed((): readonly UsageRow[] => ledger.value.rows)

type UsageKey = Pick<UsageRow, 'provider' | 'model' | 'conversation'>
export type UsageCount = UsageKey & Partial<Omit<UsageRow, keyof UsageKey | 'day'>>

const NUMBERS = ['replies', 'input', 'output', 'cacheRead', 'cacheWrite'] as const

function add(rows: readonly UsageRow[], day: string, used: UsageCount): UsageRow[] {
  const { provider, model, conversation } = used
  const same = (row: UsageRow) =>
    row.day === day &&
    row.provider === provider &&
    row.model === model &&
    row.conversation === conversation
  const row: UsageRow = rows.find(same) ?? {
    day,
    provider,
    model,
    conversation,
    replies: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: null
  }
  const sum = { ...row }
  for (const name of NUMBERS) sum[name] += used[name] ?? 0
  if (typeof used.cost === 'number') sum.cost = (row.cost ?? 0) + used.cost
  return [...rows.filter((other) => !same(other)), sum]
}

/** Counts what one step or one reply used, unless the person turned the count off. */
export function countUsage(used: UsageCount, now = Date.now()): void {
  if (!isUsageEnabled()) return
  const { rows, since, seeded } = ledger.value
  const oldest = dayOf(now - KEPT_DAYS * DAY_MS)
  ledger.value = {
    since: since ?? now,
    seeded,
    rows: add(
      rows.filter(({ day }) => day > oldest),
      dayOf(now),
      used
    )
  }
}

/** Counts, once, the events recorded before this count existed, so it does not start from nothing. */
export function countEarlierUsage(events: readonly DiagnosticEvent[]): void {
  const { rows, since, seeded } = ledger.value
  if (seeded || !isUsageEnabled()) return
  const runs = new Set<string>()
  let counted: UsageRow[] = [...rows]
  for (const { attributes, name, runId, sessionId, timestamp } of events) {
    if (name !== 'model.step.completed' || (since !== null && timestamp >= since)) continue
    const tokens = (key: string) => {
      const value = attributes[key]
      return typeof value === 'number' ? value : 0
    }
    const first = runId !== undefined && !runs.has(runId)
    if (first) runs.add(runId)
    counted = add(counted, dayOf(timestamp), {
      provider: String(attributes.provider ?? 'unknown'),
      model: String(attributes.model ?? 'unknown'),
      conversation: sessionId ?? null,
      replies: first ? 1 : 0,
      input: tokens('inputTokens'),
      output: tokens('outputTokens'),
      cacheRead: tokens('cacheReadTokens'),
      cacheWrite: tokens('cacheWriteTokens')
    })
  }
  ledger.value = { since, seeded: true, rows: counted }
}

export function clearUsage(): void {
  ledger.value = { ...empty(), seeded: true }
}
