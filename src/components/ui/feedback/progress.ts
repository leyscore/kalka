import { clamp } from 'es-toolkit/math'

/** How far a long operation has come, as its producer reports it. */
export interface ProgressAmount {
  /** Units done so far. */
  value?: number
  /** Units in all; left out, with `value`, when the producer cannot tell how much work remains. */
  max?: number
}

/** Whole percent done, or `null` for work that cannot be measured (the bar then pulses). */
export function progressPercent(amount?: ProgressAmount | null): number | null {
  const done = amount?.value
  const total = amount?.max
  if (done === undefined || total === undefined || total <= 0) return null
  return clamp(Math.round((done / total) * 100), 0, 100)
}
