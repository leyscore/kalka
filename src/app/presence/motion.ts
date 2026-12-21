import type { Vector } from '@kalka/scene-graph/primitives'

/** Milliseconds a cursor takes to catch up with its owner. */
export const CURSOR_GLIDE_MS = 180
/** Milliseconds a following view takes to reach a new place. */
export const FOLLOW_GLIDE_MS = 260

/** Movement between two points over `duration` ms, on the `performance.now()` clock. */
export interface Glide {
  from: Vector
  to: Vector
  start: number
  duration: number
}

/** The share of a glide's time that has passed, from 0 to 1; one without a duration is over. */
export function glideProgress({ start, duration }: Glide, now: number): number {
  if (duration <= 0) return 1
  return Math.min(1, Math.max(0, (now - start) / duration))
}

/** Most of the way at once, then a soft landing that never overshoots. */
export function easeOutCubic(progress: number): number {
  const left = Math.min(1, Math.max(0, 1 - progress))
  return 1 - left * left * left
}

export function glideAt(glide: Glide, now: number): { point: Vector; done: boolean } {
  const { from, to } = glide
  const progress = glideProgress(glide, now)
  const eased = easeOutCubic(progress)
  return {
    point: { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased },
    done: progress === 1
  }
}

/**
 * Sends a glide to a new end from wherever it is at `now`, so updates that arrive mid-way bend its
 * path instead of making it jump. With nothing to continue, the point starts out at its end.
 */
export function retarget(
  current: Glide | undefined,
  to: Vector,
  now: number,
  duration: number
): Glide {
  if (!current) return { from: to, to, start: now, duration: 0 }
  const unchanged = current.to.x === to.x && current.to.y === to.y
  return unchanged ? current : { from: glideAt(current, now).point, to, start: now, duration }
}
