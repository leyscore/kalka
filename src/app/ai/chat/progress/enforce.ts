import type { Chat } from '@ai-sdk/vue'
import { useIntervalFn } from '@vueuse/core'
import type { UIMessage } from 'ai'
import { watch } from 'vue'

import { updateMessage, withMetadata } from '@/app/ai/chat/metadata'
import { questionWaitMs } from '@/app/ai/questions/queue'

import { isRunning } from './live'
import { runMetadata, runStatsOf, type RunStats } from './stats'
import { runTimeLimit, runTimeLimitMinutes } from './time-limit'

/** How often running replies are held against the limit; a reply may run this much over it. */
const CHECK_MS = 1000

/** A conversation the limit applies to, and how to stop its reply the way Stop does. */
export interface LimitedChat {
  chat: Chat<UIMessage>
  stop: () => void
}

/** The message with `stats` added to what its run already recorded. */
export function withRunStats(message: UIMessage, stats: RunStats): UIMessage {
  return withMetadata(message, runMetadata({ ...runStatsOf(message), ...stats }))
}

/**
 * Stops every reply that runs past the chat's time limit, the main chat's and each named
 * agent's alike, as Stop would, then marks the stopped reply with the limit so the transcript
 * says why it ended. A reply is timed from when it was sent; changing the limit applies to
 * replies already running. Time the person spends answering an agent's questions does not count.
 */
export function useRunTimeLimit(chats: () => readonly LimitedChat[]): void {
  const check = createRunTimeLimiter(chats)
  useIntervalFn(check, CHECK_MS)
  // A reply that starts or ends is seen at once, not at the next tick.
  watch(() => chats().map(({ chat }) => chat.status), check, { immediate: true })
}

/**
 * The check `useRunTimeLimit` runs every second and whenever a reply starts or ends: it stops the
 * replies past the limit and marks those it stopped once they have ended.
 */
export function createRunTimeLimiter(
  chats: () => readonly LimitedChat[],
  clock: () => number = Date.now,
  waited: (now: number) => number = questionWaitMs
): () => void {
  const startedAt = new WeakMap<Chat<UIMessage>, number>()
  const waitedAtStart = new WeakMap<Chat<UIMessage>, number>()
  const limited = new WeakMap<Chat<UIMessage>, number>()

  return function check(): void {
    const minutes = runTimeLimitMinutes(runTimeLimit.value)
    const now = clock()
    for (const { chat, stop } of chats()) {
      if (!isRunning(chat.status)) {
        const limit = limited.get(chat)
        if (limit !== undefined) markLimited(chat, limit, now)
        limited.delete(chat)
        startedAt.delete(chat)
        waitedAtStart.delete(chat)
        continue
      }
      const start = startedAt.get(chat) ?? now
      startedAt.set(chat, start)
      const waitedBefore = waitedAtStart.get(chat) ?? waited(now)
      waitedAtStart.set(chat, waitedBefore)
      const working = now - start - (waited(now) - waitedBefore)
      if (minutes === null || limited.has(chat) || working < minutes * 60_000) continue
      limited.set(chat, minutes)
      stop()
    }
  }
}

function markLimited(chat: Chat<UIMessage>, minutes: number, now: number): void {
  const reply = chat.messages.at(-1)
  if (reply?.role !== 'assistant') return
  // A stopped stream never reaches its finish, so the reply's end is stamped here.
  const finishedAt = runStatsOf(reply).finishedAt ?? now
  updateMessage(chat, reply.id, (message) =>
    withRunStats(message, { timeLimit: minutes, finishedAt })
  )
}
