<script setup lang="ts">
import { tv, type ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import { fromPercent, toPercent } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/paint/field'

/** One line for a paint: its swatch, its value and its opacity, then the variable button. */
const {
  class: className,
  opacity,
  opacityLabel,
  ui
} = defineProps<{
  /** From 0 to 1, shown as a percentage. */
  opacity: number
  opacityLabel: string
  class?: ClassValue
  ui?: ThemeUI<typeof theme>
}>()
/** `update:opacity` follows a scrub step by step; `commit:opacity` comes once when it ends. */
const emit = defineEmits<{
  'update:opacity': [opacity: number]
  'commit:opacity': [opacity: number]
}>()
defineSlots<{
  preview(): VNode[]
  value(): VNode[]
  binding?(): VNode[]
}>()

const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)
/** The number sits inside this field's frame, so it drops its own. */
const BARE = {
  root: 'h-full rounded-none border-0 bg-transparent shadow-none',
  leading: 'hidden',
  field: 'pl-1.5',
  display: 'pl-1.5'
}
</script>

<template>
  <div data-slot="paint-field" data-property="paint" :class="classes.root">
    <div data-slot="preview" :class="classes.preview"><slot name="preview" /></div>
    <div data-slot="value" :class="classes.value"><slot name="value" /></div>
    <div data-slot="divider" :class="classes.divider" />
    <NumberField
      data-property="opacity"
      suffix="%"
      :aria-label="opacityLabel"
      :inherit-binding="false"
      :model-value="toPercent(opacity)"
      :min="0"
      :max="100"
      :class="classes.opacity"
      :ui="BARE"
      @update:model-value="emit('update:opacity', fromPercent($event))"
      @commit="(percent) => emit('commit:opacity', fromPercent(percent))"
    />
    <div v-if="$slots.binding" data-slot="binding" :class="classes.binding">
      <slot name="binding" />
    </div>
  </div>
</template>
