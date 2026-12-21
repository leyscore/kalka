<script setup lang="ts">
import type { HTMLAttributes } from 'vue'

import type { Fill } from '@kalka/scene-graph'

import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { fillSwatchTrigger } from '@/theme/paint/swatch-trigger'

/** A fill's swatch as a button, such as the one that opens a color picker. */
const {
  disabled = false,
  size = 'sm',
  background,
  class: className,
  fill,
  label,
  ui
} = defineProps<{
  fill: Fill
  label: string
  size?: 'sm' | 'md'
  disabled?: boolean
  /** A CSS background drawn instead of the fill's own, such as a mixed selection's. */
  background?: string
  class?: HTMLAttributes['class']
  ui?: { root?: string; swatch?: string; preview?: string }
}>()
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
