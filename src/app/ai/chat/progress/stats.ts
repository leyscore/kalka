import type { UIMessage, UIMessageChunk } from 'ai'
import * as v from 'valibot'

import { messageMetadata } from '@/app/ai/chat/metadata'

/**
 * How long a reply took and how many tokens it used, kept in its message metadata under `run` so
 * a finished reply still says so after the conversation is reopened. Transports stamp the start
 * and the end on the stream's own `start` and `finish` chunks; those that know their usage add
 * `tokens` as it grows. A reply the time limit stopped says which limit, in minutes.
 */
const RunStatsSchema = v.object({
  startedAt: v.optional(v.pipe(v.number(), v.finite())),
  finishedAt: v.optional(v.pipe(v.number(), v.finite())),
  tokens: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0))),
  timeLimit: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0)))
})

export type RunStats = v.InferOutput<typeof RunStatsSchema>

/** What the message's metadata says about its run; empty when it says nothing. */
export function runStatsOf(message: UIMessage | undefined): RunStats {
  if (!message) return {}
  const parsed = v.safeParse(RunStatsSchema, messageMetadata(message).run)
  return parsed.success ? parsed.output : {}
}

/** The metadata patch that records `stats` beside what the run already recorded. */
export function runMetadata(stats: RunStats): { run: RunStats } {
  return { run: stats }
}

/** The milliseconds a finished run took, or null when it did not record both ends. */
export function runDuration(stats: RunStats): number | null {
  if (stats.startedAt === undefined || stats.finishedAt === undefined) return null
  return Math.max(0, stats.finishedAt - stats.startedAt)
}

/**
 * A reply's stream with its start and end stamped in its metadata. The clock is the caller's so
 * tests can hold it still.
 */
export function stampRunTimes(
  stream: ReadableStream<UIMessageChunk>,
  now: () => number = Date.now
): ReadableStream<UIMessageChunk> {
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (chunk.type === 'start') {
          controller.enqueue({ ...chunk, messageMetadata: merge(chunk, { startedAt: now() }) })
        } else if (chunk.type === 'finish') {
          controller.enqueue({ ...chunk, messageMetadata: merge(chunk, { finishedAt: now() }) })
        } else {
          controller.enqueue(chunk)
        }
      }
    })
  )
}

const PatchRecord = v.record(v.string(), v.unknown())

function merge(
  chunk: Extract<UIMessageChunk, { type: 'start' | 'finish' }>,
  stats: RunStats
): Record<string, unknown> {
  const existing = v.is(PatchRecord, chunk.messageMetadata) ? chunk.messageMetadata : {}
  const run = v.is(PatchRecord, existing.run) ? existing.run : {}
  return { ...existing, run: { ...run, ...stats } }
}

/**
 * A step's or a turn's token count: what the model read for the first time plus what it wrote.
 * An agent sends its whole conversation again on every model call of a turn, so a turn of thirty
 * tool calls reads the same prompt, tool list and page thirty times. Providers serve those repeats
 * from their prompt cache at a fraction of the price, and counting them made a page look like
 * millions of tokens, so cache reads are left out.
 */
export function usageTokens(usage: {
  inputTokens?: number | null
  outputTokens?: number | null
  totalTokens?: number | null
  cachedReadTokens?: number | null
  inputTokenDetails?: { cacheReadTokens?: number | null }
}): number {
  const total =
    typeof usage.totalTokens === 'number'
      ? usage.totalTokens
      : (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
  const cacheRead = usage.cachedReadTokens ?? usage.inputTokenDetails?.cacheReadTokens ?? 0
  return Math.max(usage.outputTokens ?? 0, total - cacheRead)
}
