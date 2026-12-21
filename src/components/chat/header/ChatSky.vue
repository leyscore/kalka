<script setup lang="ts">
import { slotClasses } from '@/components/ui/styles'
import { chatSkyTheme } from '@/theme/chat/sky'

/** The few stars and dotted clouds of the sky, kept to the right so nothing moves behind the agent's tile. */
const STARS = [
  { right: 18, top: 46, size: 9, duration: 3.2, delay: 0 },
  { right: 58, top: 70, size: 5, duration: 2.6, delay: 0.7 },
  { right: 96, top: 50, size: 6, duration: 3.8, delay: 1.3 },
  { right: 38, top: 84, size: 4, duration: 2.9, delay: 0.4 }
]
const CLOUDS = [
  { right: 64, top: 58, width: 34 },
  { right: 12, top: 78, width: 22 }
]

const classes = slotClasses(chatSkyTheme())
const stars = STARS.map(({ right, top, size, duration, delay }) => ({
  right: `${right}px`,
  top: `${top}px`,
  width: `${size}px`,
  height: `${size}px`,
  '--glow-duration': `${duration}s`,
  '--glow-delay': `${delay}s`
}))
const clouds = CLOUDS.map(({ right, top, width }) => ({
  right: `${right}px`,
  top: `${top}px`,
  width: `${width}px`
}))
</script>

<template>
  <div aria-hidden="true" :class="classes.decor">
    <span v-for="(place, index) in stars" :key="index" :class="classes.star" :style="place" />
    <span v-for="(place, index) in clouds" :key="index" :class="classes.cloud" :style="place" />
  </div>
</template>
