<script lang="ts">
import type { ThemeUI } from '@/components/ui/styles'
import type swatchTheme from '@/theme/paint/fill-swatch'

export type FillSwatchUI = ThemeUI<typeof swatchTheme>
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { Fill } from '@kalka/scene-graph'
import { FillSwatch as FillSwatchPrimitive, type FillSwatchSlotProps } from '@kalka/vue'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import theme from '@/theme/paint/fill-swatch'

/** A small square of a fill over a checkerboard, so transparency shows. */
const {
  class: className,
  fill,
  label,
  ui
} = defineProps<
  Restyled<typeof theme> & {
    fill: Fill
    /** Names the swatch where nothing beside it does. */
    label?: string
  }
>()
defineSlots<{
  /** Replaces the preview; `background` is the fill as a CSS background. */
  default?(props: FillSwatchSlotProps): VNode[]
}>()
const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <FillSwatchPrimitive v-slot="swatch" :fill="fill" :label="label" :class="classes.root">
    <slot v-bind="swatch">
      <span :class="classes.preview" :style="{ background: swatch.background }" />
    </slot>
  </FillSwatchPrimitive>
</template>
