import { useIntervalFn } from '@vueuse/core'
import { isToolUIPart, type ChatStatus, type UIMessage } from 'ai'
import { computed, ref, watch, type ComputedRef, type MaybeRefOrGetter, toValue } from 'vue'

import { toolName, type ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import {
  plannedSections,
  toolPhase,
  type PlannedStepSection,
  type ToolPhase
} from '@/app/ai/chat/tool-calls/phase'
import { questionWaitMs } from '@/app/ai/questions/queue'
import type { RunTimeLimit } from '@/app/settings/preferences/store'

import { estimateRemaining } from './estimate'
import { runStatsOf } from './stats'
import { timeLeft } from './time-limit'

/** How often the clock of a running reply ticks. */
const TICK_MS = 1000

export function isRunning(status: ChatStatus): boolean {
  return status === 'submitted' || status === 'streaming'
}

/** The reply a running chat is writing: its last message, once the reply has begun. */
function runningReply(messages: readonly UIMessage[]): UIMessage | undefined {
  const last = messages.at(-1)
  return last?.role === 'assistant' ? last : undefined
}

/** Every tool call of a reply, in order. */
export function replyToolParts(message: UIMessage | undefined): ToolCallPart[] {
  return message?.parts.filter((part): part is ToolCallPart => isToolUIPart(part)) ?? []
}

export interface RunProgress {
  running: boolean
  /** Milliseconds since the reply was sent. */
  elapsed: number
  /** Tokens the reply used so far, when its agent reports them. */
  tokens: number | null
  /** The sections the agent announced, each built or not; null when it announced none. */
  sections: PlannedStepSection[] | null
  /** The first section not built yet, which the agent is on. */
  currentSection: string | null
  /** What the agent's latest call is for; null before its first call. */
  phase: ToolPhase | null
  /** About how long the reply still needs, from its pace; null until it can tell. */
  remaining: number | null
  /** Milliseconds before the time limit stops the reply, or null without one. */
  limitLeft: number | null
}

/**
 * What the chat shows of a reply while it runs: how long it has run, its tokens, the sections the
 * agent announced with ✓ as they are built, and an estimate of what is left. The clock starts
 * when the message is sent, so a reply still waiting for its model already counts.
 */
export function useRunProgress(
  messages: MaybeRefOrGetter<readonly UIMessage[]>,
  status: MaybeRefOrGetter<ChatStatus>,
  limit: MaybeRefOrGetter<RunTimeLimit>
): ComputedRef<RunProgress> {
  const startedAt = ref<number | null>(null)
  /** How long questions had waited for the person when the reply started. */
  const waitedAtStart = ref(0)
  const now = ref(Date.now())
  const ticker = useIntervalFn(() => (now.value = Date.now()), TICK_MS, { immediate: false })
  watch(
    () => isRunning(toValue(status)),
    (running) => {
      now.value = Date.now()
      if (running) {
        if (startedAt.value === null) waitedAtStart.value = questionWaitMs(now.value)
        startedAt.value ??= now.value
        ticker.resume()
      } else {
        startedAt.value = null
        ticker.pause()
      }
    },
    { immediate: true }
  )
  return computed(() => {
    const running = isRunning(toValue(status))
    const reply = running ? runningReply(toValue(messages)) : undefined
    const stats = runStatsOf(reply)
    // The local clock started as the message was sent; the reply's own stamp comes a moment later.
    // It stops while the agent waits for the person's answers, as the time limit does.
    const waiting = running ? questionWaitMs(now.value) - waitedAtStart.value : 0
    const start = (startedAt.value ?? stats.startedAt ?? now.value) + waiting
    const elapsed = running ? Math.max(0, now.value - start) : 0
    const parts = replyToolParts(reply)
    const sections = plannedSections(parts)
    const latest = parts.at(-1)
    return {
      running,
      elapsed,
      tokens: stats.tokens ?? null,
      sections,
      currentSection: sections?.find((section) => !section.done)?.name ?? null,
      phase: latest ? toolPhase(toolName(latest)) : null,
      remaining: estimateRemaining(sections, elapsed),
      limitLeft: running ? timeLeft(toValue(limit), start, now.value) : null
    }
  })
}
