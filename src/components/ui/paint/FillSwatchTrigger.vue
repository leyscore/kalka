<script setup lang="ts">
import type { Fill } from '@kalka/scene-graph'

import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import { fillSwatchTrigger } from '@/theme/paint/swatch-trigger'

/** A fill's swatch as a button, such as the one that opens a color picker. */
const {
  size = 'sm',
  class: className,
  ui
} = defineProps<
  Restyled<{ slots: Record<'preview' | 'root' | 'swatch', unknown> }> & {
    fill: Fill
    label: string
    /** A CSS background drawn instead of the fill's own, such as a mixed selection's. */
    background?: string
    disabled?: boolean
    size?: 'sm' | 'md'
  }
>()
const classes = useSlotClasses(
  () => fillSwatchTrigger({ size: size }),
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <button
    type="button"
    data-slot="swatch-trigger"
    :aria-label="label"
    :disabled="disabled"
    :class="classes.root"
  >
    <FillSwatch v-slot="swatch" :fill="fill" :class="classes.swatch">
      <span :class="classes.preview" :style="{ background: background ?? swatch.background }" />
    </FillSwatch>
  </button>
</template>
