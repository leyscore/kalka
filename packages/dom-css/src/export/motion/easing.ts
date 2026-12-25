// The curves animations follow, as CSS writes them and as numbers.

const SPRING_STEPS = 32

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** How far a spring of this bounce has come, from 0 to 1 and past it, at a share of its time. */
function springAt(bounce: number, share: number): number {
  if (share >= 1) return 1
  const damping = 1 - 0.75 * clamp(bounce)
  const frequency = 6.9 / damping
  const damped = frequency * Math.sqrt(1 - damping * damping)
  const decay = Math.exp(-damping * frequency * share)
  const swing = ((damping * frequency) / damped) * Math.sin(damped * share)
  return 1 - decay * (Math.cos(damped * share) + swing)
}

/**
 * A spring as a CSS `linear()` easing: a damped oscillation that settles by the end of the
 * duration, overshooting more the higher the bounce.
 */
export function springEasing(bounce: number): string {
  const points = Array.from(
    { length: SPRING_STEPS + 1 },
    (_, index) => Math.round(springAt(bounce, index / SPRING_STEPS) * 1000) / 1000
  )
  return `linear(${points.join(', ')})`
}

/** How a value goes from one key to the next. `hold` stays, then jumps. */
export const MOTION_EASINGS = ['linear', 'in', 'out', 'in-out', 'spring', 'hold'] as const
export type MotionEasing = (typeof MOTION_EASINGS)[number]

type Bezier = readonly [x1: number, y1: number, x2: number, y2: number]

const CURVES: Record<'in' | 'out' | 'in-out', Bezier> = {
  in: [0.7, 0, 0.84, 0],
  out: [0.16, 1, 0.3, 1],
  'in-out': [0.65, 0, 0.35, 1]
}
const SPRING_BOUNCE = 0.5

export function motionEasingCSS(easing: MotionEasing): string {
  if (easing === 'linear') return 'linear'
  if (easing === 'hold') return 'step-end'
  if (easing === 'spring') return springEasing(SPRING_BOUNCE)
  return `cubic-bezier(${CURVES[easing].join(', ')})`
}

/** One coordinate of a curve from 0 to 1 whose handles are at `a` and `b`. */
const along = (a: number, b: number, t: number) =>
  3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3

function bezierAt([x1, y1, x2, y2]: Bezier, share: number): number {
  let low = 0
  let high = 1
  // The x of an easing only grows, so halving the interval finds the point.
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2
    if (along(x1, x2, middle) < share) low = middle
    else high = middle
  }
  return along(y1, y2, (low + high) / 2)
}

/** How far a value has come between two keys at a share of the time between them. */
export function motionEasingAt(easing: MotionEasing, share: number): number {
  const at = clamp(share)
  if (at === 1) return 1
  if (easing === 'linear') return at
  if (easing === 'hold') return 0
  if (easing === 'spring') return springAt(SPRING_BOUNCE, at)
  return bezierAt(CURVES[easing], at)
}
