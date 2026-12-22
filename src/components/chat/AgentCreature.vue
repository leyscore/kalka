<script setup lang="ts">
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'

import { PIXEL_AVATAR_SIZE, pixelAvatarGrid } from '@/app/collab/avatar'
import { agentNameColor } from '@/app/presence/colors'

/**
 * An agent's pixel creature, drawn in the current text color unless told otherwise: the same creature its name gets
 * everywhere, so an agent is recognised by its shape. Decorative; the name is always beside it.
 */
const { ownColor = false, seed } = defineProps<{
  seed: string
  /** Drawn in the color its name gives it, where no document says another. */
  ownColor?: boolean
}>()

const cells = computed(() =>
  pixelAvatarGrid(seed).flatMap((row, y) => row.flatMap((on, x) => (on ? [{ x, y }] : [])))
)
</script>

<template>
  <svg
    aria-hidden="true"
    :viewBox="`0 0 ${PIXEL_AVATAR_SIZE} ${PIXEL_AVATAR_SIZE}`"
    shape-rendering="crispEdges"
    fill="currentColor"
    class="block shrink-0"
    :style="ownColor ? { color: colorToCSS(agentNameColor(seed)) } : undefined"
  >
    <rect
      v-for="cell in cells"
      :key="`${cell.x}-${cell.y}`"
      :x="cell.x"
      :y="cell.y"
      width="1"
      height="1"
    />
  </svg>
</template>
