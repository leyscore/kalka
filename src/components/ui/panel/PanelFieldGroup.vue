<script lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { PanelFieldGroupTheme } from '@/theme/panel/field-group'

export interface PanelFieldGroupProps {
  label?: string
  /** The id of the field the label names. */
  for?: string
  class?: ClassValue
  ui?: ThemeUI<PanelFieldGroupTheme>
}

export interface PanelFieldGroupSlots {
  default(): VNode[]
}
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/panel/field-group'

/** A label over one or more fields that belong together, such as X and Y. */
const { class: className, for: forId, label, ui } = defineProps<PanelFieldGroupProps>()
defineSlots<PanelFieldGroupSlots>()
const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <div data-slot="root" data-panel-field-group :class="classes.root">
    <label v-if="label" data-slot="label" :for="forId" :class="classes.label">
      {{ label }}
    </label>
    <div data-slot="container" :class="classes.container"><slot /></div>
  </div>
</template>
