<script setup lang="ts">
import {
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
  type TooltipContentProps
} from 'reka-ui'
import { computed } from 'vue'

import type { Rect } from '@kalka/scene-graph/primitives'

/**
 * A tooltip on a place of the canvas. The canvas draws what is there itself, so there is no
 * element to hang on: the bubble is given a rectangle of the canvas instead.
 */
defineOptions({ inheritAttrs: false })
const { canvas, place, open, side, surface } = defineProps<{
  canvas: HTMLElement | null
  /** From the canvas's top left corner; nothing when there is nothing to point at. */
  place?: Rect
  open: boolean
  side: TooltipContentProps['side']
  surface: string
}>()

const GAP = 8

const reference = computed(() => {
  if (!canvas || !place) return null
  const { x, y, width, height } = place
  /** Read each time, as the canvas moves with the panels around it. */
  function getBoundingClientRect(): DOMRect {
    const { left, top } = canvas?.getBoundingClientRect() ?? { left: 0, top: 0 }
    return new DOMRect(left + x, top + y, width, height)
  }
  return { getBoundingClientRect }
})
</script>

<template>
  <TooltipProvider :delay-duration="0" disable-hoverable-content>
    <TooltipRoot :open="place !== undefined && open">
      <TooltipTrigger v-if="reference" :reference="reference" as-child>
        <span class="hidden" />
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          v-bind="$attrs"
          :class="surface"
          :side="side"
          align="start"
          :side-offset="GAP"
          :collision-padding="GAP"
        >
          <slot />
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
