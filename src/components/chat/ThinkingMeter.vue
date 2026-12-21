<script setup lang="ts">
import type { ThinkingLevel } from '@/app/ai/models/types'
import { slotClasses } from '@/components/ui/styles'
import { chatThinkingTheme } from '@/theme/chat/thinking'

/** How hard the model thinks, as stars out of five. */
const { level } = defineProps<{ level: ThinkingLevel }>()

const STARS = 5
/** The stars each level fills. The provider's default greys them all: the provider decides. */
const LIT = {
  default: STARS,
  off: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: STARS
} satisfies Record<ThinkingLevel, number>
const classes = slotClasses(chatThinkingTheme())
</script>

<template>
  <span aria-hidden="true" data-slot="thinking-meter" :class="classes.meter" :data-level="level">
    <span
      v-for="star in STARS"
      :key="star"
      :class="classes.star"
      :data-filled="star <= LIT[level]"
    />
  </span>
</template>
