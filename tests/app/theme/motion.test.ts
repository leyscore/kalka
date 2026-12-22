import { expect, test } from 'bun:test'

import type { Transition } from 'motion-v'

import { motionTransitions, resolveMotionTransition } from '@/theme/motion/transitions'

test.each<[string, Transition]>([
  ...Object.entries(motionTransitions),
  ['one of its own', { type: 'spring', stiffness: 100, delay: 3 }]
])('without animations, %s takes no time at all', (_, transition) => {
  expect(resolveMotionTransition(true, transition)).toBe(transition)
  // Nothing of it may be left: a spring ignores the duration, and a delay still waits.
  expect(resolveMotionTransition(false, transition)).toEqual({ duration: 0 })
})
