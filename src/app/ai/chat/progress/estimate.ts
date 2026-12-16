import type { PlannedStepSection } from '@/app/ai/chat/tool-calls/phase'

/** Below this, an estimate would only say how fast the shell was written: wait for a section. */
const MIN_ELAPSED_MS = 5_000

/**
 * About how long the run still needs, from the pace of the sections it built: the time so far
 * divided by the sections done, times those left. Null until a section is built, once all are,
 * or when the run planned none; it is a rough guide, rounded by whoever shows it.
 */
export function estimateRemaining(
  sections: readonly PlannedStepSection[] | null,
  elapsedMs: number
): number | null {
  if (!sections || sections.length === 0 || elapsedMs < MIN_ELAPSED_MS) return null
  const done = sections.filter((section) => section.done).length
  const left = sections.length - done
  if (done === 0 || left === 0) return null
  return (elapsedMs / done) * left
}

/** One part of a duration as the chat says it: whole minutes and seconds, or seconds alone. */
export interface DurationParts {
  minutes: number
  seconds: number
}

export function durationParts(ms: number): DurationParts {
  const total = Math.max(0, Math.round(ms / 1000))
  return { minutes: Math.floor(total / 60), seconds: total % 60 }
}

/** A running clock's face, such as 1:07 or 12:30. */
export function clockFace(ms: number): string {
  const { minutes, seconds } = durationParts(ms)
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/** A token count as the chat shows it: 950, 12.4k, 1.2M. */
export function compactTokens(tokens: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
    tokens
  )
}
