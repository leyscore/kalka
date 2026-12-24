import type { Transition } from 'motion-v'
import { computed } from 'vue'

import { animationsEnabled } from '@/app/shell/motion'
import { motionTransitions, resolveMotionTransition } from '@/theme/motion/transitions'

/** A transition under the app's motion setting: instant once animations are off. */
export function useMotionTransition(transition: Transition) {
  return computed(() => resolveMotionTransition(animationsEnabled.value, transition))
}

/** The theme's named transitions, under the app's motion setting. */
export function useMotionTransitions() {
  const slide = useMotionTransition(motionTransitions.layout)
  return {
    quick: useMotionTransition(motionTransitions.quick),
    layout: computed(() => ({ layout: slide.value }))
  }
}
