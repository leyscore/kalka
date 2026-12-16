<script setup lang="ts">
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { motion } from 'motion-v'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'

import { welcomeSound } from '@/app/onboarding/sound'
import introFilm from '@/assets/onboarding/intro.mp4'
import { welcomeIntro } from '@/theme/onboarding'

/**
 * The welcome's opening film, rendered in Blender: dawn breaks over the pixel sky and Kalka's
 * agent cursor draws the mark in space, which rises into a solid block on the sound's hit, with
 * its own sound. The welcome's layers load behind it. Once the film is over and the
 * canvas is ready, the camera dives through the mark into the canvas. A click or a key skips it.
 */
const { ready } = defineProps<{
  /** The welcome's tab is built and its canvas shows every frame. */
  ready: boolean
}>()
const emit = defineEmits<{ reveal: []; done: [] }>()
const styles = welcomeIntro()

/** The film lasts 4.5 s; past this, it counts as over even if it stalled. */
const FILM_MS = 4600
/** The film's frame, and the middle of the mark's stem in it, where the dive goes through. */
const FILM = { width: 1920, height: 1080, stemX: 814, stemY: 540 }
/** Close enough that the white stem fills any window. */
const DIVE_SCALE = 18
const video = useTemplateRef<HTMLVideoElement>('video')
const over = ref(false)
const leaving = computed(() => over.value && ready)

function finish(): void {
  over.value = true
}

useTimeoutFn(finish, FILM_MS)
useEventListener(window, 'keydown', finish)

/** Where the stem sits on screen, with the film covering the window as `object-cover` lays it. */
const origin = ref('50% 50%')
watch(leaving, (value) => {
  if (!value) return
  const scale = Math.max(window.innerWidth / FILM.width, window.innerHeight / FILM.height)
  const x = window.innerWidth / 2 + (FILM.stemX - FILM.width / 2) * scale
  const y = window.innerHeight / 2 + (FILM.stemY - FILM.height / 2) * scale
  origin.value = `${x}px ${y}px`
  emit('reveal')
})

function onLeft(): void {
  if (leaving.value) emit('done')
}

/** Plays with its sound when allowed; if the browser blocks sound, plays it silent instead. */
async function play(): Promise<void> {
  const element = video.value
  if (!element) return
  element.muted = !welcomeSound.value
  try {
    await element.play()
  } catch {
    element.muted = true
    await element.play().catch(finish)
  }
}

onMounted(play)
</script>

<template>
  <!-- The dive: through the mark's white stem, which then clears onto the first frame. -->
  <motion.div
    :class="styles.root()"
    data-test-id="welcome-intro"
    :style="{ transformOrigin: origin }"
    :initial="{ opacity: 1, scale: 1 }"
    :animate="
      leaving
        ? { opacity: [1, 1, 0], scale: [1, DIVE_SCALE, DIVE_SCALE] }
        : { opacity: 1, scale: 1 }
    "
    :transition="{
      duration: 1.1,
      times: [0, 0.5, 1],
      ease: [
        [0.7, 0, 0.84, 0],
        [0.33, 0, 0.67, 1]
      ]
    }"
    @click="finish"
    @animation-complete="onLeft"
  >
    <video
      ref="video"
      :class="styles.film()"
      :src="introFilm"
      playsinline
      preload="auto"
      aria-hidden="true"
      @ended="finish"
      @error="finish"
    />
  </motion.div>
</template>
