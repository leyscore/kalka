import { groupBy, sumBy } from 'es-toolkit'

import type { UsageRow } from './ledger'

/** US dollars for a million tokens. */
export interface ModelPrice {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export interface UsageTotals {
  tokens: number
  /** The part of what was read that came from the provider's cache, 0 to 1; null without any. */
  cached: number | null
  replies: number
  /** In US dollars; null when no price is known. */
  cost: number | null
}

export interface UsageGroup extends UsageTotals {
  key: string
  rows: readonly UsageRow[]
  /** Its part of all the tokens, 0 to 1. */
  share: number
}

/**
 * The agents that run on this computer work on a subscription, as images made with a ChatGPT plan
 * do; the others on an API key.
 */
export function onSubscription({ provider }: Pick<UsageRow, 'provider'>): boolean {
  return provider === 'chatgpt' || provider.startsWith('acp:') || provider.startsWith('harness:')
}

const tokensOf = ({ input, output }: UsageRow) => input + output

/** What a row cost: as its agent said, or worked out from the model's price. */
function costOf(row: UsageRow, price: ModelPrice | null): number | null {
  if (row.cost !== null) return row.cost
  if (!price || onSubscription(row)) return null
  const { cacheRead, cacheWrite, input, output } = row
  const fresh = Math.max(0, input - cacheRead - cacheWrite)
  const millionths =
    fresh * price.input +
    output * price.output +
    cacheRead * price.cacheRead +
    cacheWrite * price.cacheWrite
  return millionths / 1_000_000
}

export type PriceOf = (row: Pick<UsageRow, 'provider' | 'model'>) => ModelPrice | null

export function totalUsage(rows: readonly UsageRow[], priceOf: PriceOf): UsageTotals {
  const read = sumBy(rows, ({ input }) => input)
  const costs = rows.map((row) => costOf(row, priceOf(row))).filter((cost) => cost !== null)
  return {
    tokens: sumBy(rows, tokensOf),
    cached: read > 0 ? sumBy(rows, ({ cacheRead }) => cacheRead) / read : null,
    replies: sumBy(rows, ({ replies }) => replies),
    cost: costs.length > 0 ? sumBy(costs, (cost) => cost) : null
  }
}

/** The rows sorted under the keys `keyOf` gives, the largest first; a null key is left out. */
export function groupUsage(
  rows: readonly UsageRow[],
  keyOf: (row: UsageRow) => string | null,
  priceOf: PriceOf
): UsageGroup[] {
  const all = sumBy(rows, tokensOf)
  const kept = rows.filter((row) => keyOf(row) !== null)
  return Object.entries(groupBy(kept, (row) => keyOf(row) ?? ''))
    .map(([key, group]) => {
      const totals = totalUsage(group, priceOf)
      return { ...totals, key, rows: group, share: all > 0 ? totals.tokens / all : 0 }
    })
    .sort((left, right) => right.tokens - left.tokens)
}

/** The tokens of each day, days without any included. */
export function usageByDay(rows: readonly UsageRow[], days: readonly string[]) {
  return days.map((day) => ({
    day,
    tokens: sumBy(
      rows.filter((row) => row.day === day),
      tokensOf
    )
  }))
}
