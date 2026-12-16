import { computed } from 'vue'

import {
  appPreferences,
  editPreferences,
  type RunTimeLimit
} from '@/app/settings/preferences/store'

const LIMIT_MINUTES: Record<RunTimeLimit, number | null> = { off: null, '2m': 2, '10m': 10 }

/** The minutes one reply may run, or null when it may run to the end. */
export function runTimeLimitMinutes(limit: RunTimeLimit): number | null {
  return LIMIT_MINUTES[limit]
}

/** The chat's time limit, for every agent of every document; a change applies to replies already running. */
export const runTimeLimit = computed({
  get: () => appPreferences.value.chat.runTimeLimit,
  set: (limit: RunTimeLimit) =>
    editPreferences((draft) => {
      draft.chat.runTimeLimit = limit
    })
})

/** Milliseconds a reply that started at `startedAt` has left at `now`, or null without a limit. */
export function timeLeft(limit: RunTimeLimit, startedAt: number, now: number): number | null {
  const minutes = runTimeLimitMinutes(limit)
  if (minutes === null) return null
  return Math.max(0, startedAt + minutes * 60_000 - now)
}
