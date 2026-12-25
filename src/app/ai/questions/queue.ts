import { computed, shallowRef } from 'vue'

import type { AgentAnswer, AgentQuestion } from '@kalka/core/figma-api'

/** Questions an agent asked, waiting for the person in the AI panel. */
export interface PendingQuestions {
  /** The agent asking, when the host knows its name. */
  agent: string | null
  /** The agent's session, or the in-app agent's call, so its questions leave with it. */
  session: string | null
  questions: AgentQuestion[]
  resolve: (answers: AgentAnswer[] | null) => void
}

const queue = shallowRef<PendingQuestions[]>([])

/** Time questions waited for the person before the current wait, and when that wait began. */
let waitedBefore = 0
let waitingSince: number | null = null

function setQueue(next: PendingQuestions[], now = Date.now()): void {
  queue.value = next
  if (next.length > 0 && waitingSince === null) waitingSince = now
  else if (next.length === 0 && waitingSince !== null) {
    waitedBefore += now - waitingSince
    waitingSince = null
  }
}

/**
 * How long, in all, questions have waited for the person: a reply's clock and time limit leave
 * that time out, since the agent does nothing while the person answers.
 */
export function questionWaitMs(now = Date.now()): number {
  return waitedBefore + (waitingSince === null ? 0 : Math.max(0, now - waitingSince))
}

/** Every agent's questions waiting for the person, in the order the AI panel shows them. */
export const pendingQuestions = computed<readonly PendingQuestions[]>(() => queue.value)

/** The questions the AI panel shows now; others wait their turn. */
export const currentQuestions = computed(() => queue.value[0] ?? null)

/**
 * Puts an agent's questions in front of the person and resolves with their answers, or null when
 * they skip. Agents that ask at the same time wait in line. A session that asks again has given up
 * on its earlier questions, so those leave first.
 */
export function askUserInPanel(
  questions: AgentQuestion[],
  agent: string | null,
  session: string | null = null
): Promise<AgentAnswer[] | null> {
  if (session) dropSessionQuestions(session)
  return new Promise((resolve) => {
    setQueue([...queue.value, { agent, session, questions, resolve }])
  })
}

/** Removes the questions of a session that ended or stopped waiting; nobody reads the answers. */
export function dropSessionQuestions(session: string): void {
  const dropped = queue.value.filter((entry) => entry.session === session)
  if (!dropped.length) return
  setQueue(queue.value.filter((entry) => entry.session !== session))
  for (const entry of dropped) entry.resolve(null)
}

function settle(answers: AgentAnswer[] | null): void {
  const entry = queue.value.at(0)
  if (!entry) return
  setQueue(queue.value.slice(1))
  entry.resolve(answers)
}

/** Sends the person's answers to the agent that asked. */
export function answerQuestions(answers: AgentAnswer[]): void {
  settle(answers)
}

/** Tells the agent the person skipped its questions. */
export function skipQuestions(): void {
  settle(null)
}
