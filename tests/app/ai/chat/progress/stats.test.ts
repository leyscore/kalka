import { expect, test } from 'bun:test'

import type { UIMessage, UIMessageChunk } from 'ai'

import {
  runDuration,
  runMetadata,
  runStatsOf,
  stampRunTimes,
  usageTokens
} from '@/app/ai/chat/progress/stats'

function streamOf(chunks: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    }
  })
}

async function read(stream: ReadableStream<UIMessageChunk>): Promise<UIMessageChunk[]> {
  const chunks: UIMessageChunk[] = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

test('a reply stream records when it started and ended, beside what the agent reported', async () => {
  let clock = 1000
  const chunks = await read(
    stampRunTimes(
      streamOf([
        { type: 'start' },
        { type: 'text-start', id: 't' },
        { type: 'finish', messageMetadata: runMetadata({ tokens: 420 }) }
      ]),
      () => (clock += 500)
    )
  )

  expect(chunks[0]).toEqual({ type: 'start', messageMetadata: { run: { startedAt: 1500 } } })
  expect(chunks[1]).toEqual({ type: 'text-start', id: 't' })
  expect(chunks[2]).toMatchObject({
    type: 'finish',
    messageMetadata: { run: { tokens: 420, finishedAt: 2000 } }
  })
})

test('a message says how long its run took only when it recorded both ends', () => {
  const message = (metadata: unknown): UIMessage => ({
    id: 'm',
    role: 'assistant',
    parts: [],
    metadata
  })

  const finished = runStatsOf(message({ run: { startedAt: 1000, finishedAt: 4500, tokens: 9 } }))
  expect(runDuration(finished)).toBe(3500)
  expect(runDuration(runStatsOf(message({ run: { startedAt: 1000 } })))).toBeNull()
  expect(runStatsOf(message({ run: { tokens: 'many' } }))).toEqual({})
  expect(runStatsOf(undefined)).toEqual({})
})

test('tokens count what the model read and wrote, preferring its own total', () => {
  expect(usageTokens({ inputTokens: 100, outputTokens: 20, totalTokens: 150 })).toBe(150)
  expect(usageTokens({ inputTokens: 100, outputTokens: 20 })).toBe(120)
  expect(usageTokens({ inputTokens: null, outputTokens: undefined })).toBe(0)
  // An ACP turn counts its cache reads in the total; they are left out.
  expect(
    usageTokens({
      inputTokens: 2_000,
      outputTokens: 30_000,
      cachedReadTokens: 1_500_000,
      cachedWriteTokens: 70_000,
      totalTokens: 1_602_000
    })
  ).toBe(102_000)
  // The AI SDK counts cache reads inside its input tokens.
  expect(
    usageTokens({
      inputTokens: 50_000,
      outputTokens: 1_000,
      totalTokens: 51_000,
      inputTokenDetails: { cacheReadTokens: 45_000 }
    })
  ).toBe(6_000)
})
