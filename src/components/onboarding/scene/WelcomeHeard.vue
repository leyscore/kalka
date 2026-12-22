<script setup lang="ts">
import { welcomeScene } from '@/theme/onboarding'

/** What the field hears as someone dictates: the words so far, over their sound. */
const { words } = defineProps<{ words: string }>()
const ui = welcomeScene()
/** How tall each bar of the sound stands, in hundredths of the wave. */
const SOUND = [
  20, 34, 58, 80, 46, 70, 96, 62, 38, 74, 88, 52, 30, 64, 82, 44, 26, 58, 70, 40, 22, 36, 60, 28
]
</script>

<template>
  <div :class="ui.heard()" aria-hidden="true">
    <span :class="ui.heardWords()">{{ words }}</span>
    <span :class="ui.sound()">
      <span
        v-for="(height, index) in SOUND"
        :key="index"
        :class="ui.soundBar()"
        :style="{ height: `${height}%`, '--wave-delay': `${-index * 0.13}s` }"
      />
    </span>
  </div>
</template>
