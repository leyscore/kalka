import type { Transition } from 'motion-v'

/** The timings of what motion-v animates, in seconds. What CSS animates is timed in its theme. */
export const motionTransitions = {
  layout: { type: 'spring', stiffness: 500, damping: 30 },
  quick: { duration: 0.15 },
  immediate: { duration: 0 }
} as const satisfies Record<string, Transition>

/** `transition`, or an instant change where the person turned animations off. */
export const resolveMotionTransition = (enabled: boolean, transition: Transition): Transition =>
  enabled ? transition : motionTransitions.immediate
