<script setup lang="ts">
import { welcomeScene } from '@/theme/onboarding'

/**
 * A cursor as the canvas draws people and agents (`svg-overlay/layers/presence.ts`): the arrow
 * of kalka.design's hero, white-edged, and a name tag in the same color; an agent's tag starts
 * with a sparkle. Decorative: the illustration's words are beside it.
 */
const {
  name,
  color,
  agent = false
} = defineProps<{
  name: string
  /** A CSS color. */
  color: string
  agent?: boolean
}>()
const ui = welcomeScene()
</script>

<template>
  <span :class="ui.cursor()" :style="{ '--cursor': color }" aria-hidden="true">
    <span :class="ui.arrow()"><span :class="ui.arrowFill()" /></span>
    <span :class="ui.tag()">
      <icon-hugeicons-sparkles v-if="agent" class="size-2.5" />
      {{ name }}
    </span>
  </span>
</template>
