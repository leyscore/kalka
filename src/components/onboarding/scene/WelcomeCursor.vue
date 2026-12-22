<script setup lang="ts">
import { welcomeScene } from '@/theme/onboarding'

/**
 * A cursor as the canvas draws people and agents (`svg-overlay/layers/presence.ts`): the arrow
 * of kalka.design's hero, white-edged, and a name tag in the same color; an agent's tag starts
 * with a sparkle. It glides to each new point, as presence cursors do.
 */
const {
  name,
  color,
  x,
  y,
  agent = false
} = defineProps<{
  name: string
  /** A CSS color. */
  color: string
  /** Where its tip points, in the page's own pixels. */
  x: number
  y: number
  agent?: boolean
}>()
const ui = welcomeScene()
</script>

<template>
  <span
    :class="ui.cursor()"
    :style="{ '--cursor': color, transform: `translate(${x}px, ${y}px)` }"
    aria-hidden="true"
  >
    <span :class="ui.pointer()">
      <span :class="ui.arrow()"><span :class="ui.arrowFill()" /></span>
      <span :class="ui.tag()">
        <icon-hugeicons-sparkle v-if="agent" class="size-2.5" />
        {{ name }}
      </span>
    </span>
  </span>
</template>
