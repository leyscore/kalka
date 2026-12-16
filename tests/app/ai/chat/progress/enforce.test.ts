import { afterEach, expect, test } from 'bun:test'

import type { Chat } from '@ai-sdk/vue'
import type { ChatStatus, UIMessage } from 'ai'

import { createRunTimeLimiter } from '@/app/ai/chat/progress/enforce'
import { runStatsOf } from '@/app/ai/chat/progress/stats'
import { runTimeLimit } from '@/app/ai/chat/progress/time-limit'

import { asDouble } from '#tests/helpers/doubles'

afterEach(() => {
  runTimeLimit.value = 'off'
})

/** A conversation whose reply is running, with a Stop that ends it as the chat's does. */
function runningChat() {
  const state: { status: ChatStatus; messages: UIMessage[]; stops: number } = {
    status: 'streaming',
    messages: [
      { id: 'ask', role: 'user', parts: [{ type: 'text', text: 'A pricing page' }] },
      { id: 'reply', role: 'assistant', parts: [], metadata: { run: { startedAt: 0, tokens: 80 } } }
    ],
    stops: 0
  }
  const chat = asDouble<Chat<UIMessage>>(state)
  return { state, entry: { chat, stop: () => state.stops++ } }
}

test('a reply past the limit is stopped once, then marked with the limit that stopped it', () => {
  runTimeLimit.value = '2m'
  let now = 0
  const { state, entry } = runningChat()
  const check = createRunTimeLimiter(
    () => [entry],
    () => now
  )

  check()
  now = 119_000
  check()
  expect(state.stops).toBe(0)

  now = 120_000
  check()
  now = 121_000
  check()
  expect(state.stops).toBe(1)

  state.status = 'ready'
  check()
  const stats = runStatsOf(state.messages.at(-1))
  expect(stats).toMatchObject({ timeLimit: 2, tokens: 80, finishedAt: 121_000 })
})

test('without a limit a reply runs to its end, and an ended reply is left as it was', () => {
  let now = 0
  const { state, entry } = runningChat()
  const check = createRunTimeLimiter(
    () => [entry],
    () => now
  )

  check()
  now = 3_600_000
  check()
  state.status = 'ready'
  check()
  expect(state.stops).toBe(0)
  expect(runStatsOf(state.messages.at(-1)).timeLimit).toBeUndefined()
})

test('time spent answering the agent’s questions does not count against the limit', () => {
  runTimeLimit.value = '2m'
  let now = 0
  let waited = 0
  const { state, entry } = runningChat()
  const check = createRunTimeLimiter(
    () => [entry],
    () => now,
    () => waited
  )

  check()
  // A minute of work, then the person reads and answers questions for two minutes.
  now = 180_000
  waited = 120_000
  check()
  expect(state.stops).toBe(0)

  now = 241_000
  check()
  expect(state.stops).toBe(1)
})
