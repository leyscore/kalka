<script setup lang="ts">
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { motion } from 'motion-v'
import { onMounted, ref } from 'vue'

import { playWelcomeCue } from '@/app/onboarding/sound'
import PixelSky from '@/components/brand/PixelSky.vue'
import { welcomeIntro } from '@/theme/onboarding'

/**
 * The welcome's opening: the night sky, the real mark assembling piece by piece, its name, then
 * the sky clears onto the canvas where the welcome's frames wait. A click or a key skips it.
 */
const emit = defineEmits<{ reveal: []; done: [] }>()
const styles = welcomeIntro()

/** The stem rises, the arm drops in, the leg swings in, each on a spring. */
const SPRING = { type: 'spring', stiffness: 170, damping: 17, mass: 0.9 } as const
const leaving = ref(false)

function reveal(): void {
  if (leaving.value) return
  leaving.value = true
  emit('reveal')
}

const { stop: stopReveal } = useTimeoutFn(reveal, 2100)
useTimeoutFn(() => playWelcomeCue('assemble'), 260)
useTimeoutFn(() => playWelcomeCue('step'), 1000)

function skip(): void {
  stopReveal()
  reveal()
}

function onLeft(): void {
  if (leaving.value) emit('done')
}

useEventListener(window, 'keydown', skip)
onMounted(() => playWelcomeCue('tick'))
</script>

<template>
  <motion.div
    :class="styles.root()"
    data-test-id="welcome-intro"
    :initial="{ opacity: 1 }"
    :animate="leaving ? { opacity: 0, scale: 1.06 } : { opacity: 1, scale: 1 }"
    :transition="{ duration: 0.7, ease: [0.65, 0, 0.35, 1] }"
    @click="skip"
    @animation-complete="onLeft"
  >
    <PixelSky />
    <div :class="styles.stage()">
      <svg viewBox="14 14 72 72" :class="styles.mark()" aria-label="Kalka" role="img">
        <motion.rect
          x="14"
          y="14"
          width="22"
          height="72"
          fill="#EFEFEC"
          :initial="{ y: 60, opacity: 0 }"
          :animate="{ y: 14, opacity: 1 }"
          :transition="{ ...SPRING, delay: 0.15 }"
        />
        <motion.path
          d="M40 50 L86 14 L86 50 Z"
          fill="#EFEFEC"
          :initial="{ x: 26, y: -30, opacity: 0 }"
          :animate="{ x: 0, y: 0, opacity: 1 }"
          :transition="{ ...SPRING, delay: 0.32 }"
        />
        <motion.path
          d="M40 50 A46 36 0 0 0 86 86 L86 50 Z"
          fill="#EFEFEC"
          :style="{ transformOrigin: '86px 50px' }"
          :initial="{ rotate: -80, opacity: 0 }"
          :animate="{ rotate: 0, opacity: 1 }"
          :transition="{ ...SPRING, delay: 0.48 }"
        />
      </svg>
      <motion.span
        :class="styles.word()"
        :initial="{ opacity: 0, y: 14, letterSpacing: '0.2em' }"
        :animate="{ opacity: 1, y: 0, letterSpacing: '-0.04em' }"
        :transition="{ duration: 0.9, delay: 0.85, ease: [0.16, 1, 0.3, 1] }"
        >Kalka</motion.span
      >
    </div>
  </motion.div>
</template>
