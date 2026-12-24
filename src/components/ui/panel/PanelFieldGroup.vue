<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses, type Restyled } from '@/components/ui/styles'
import theme from '@/theme/panel/field-group'

/** A label over one or more fields that belong together, such as X and Y. */
const {
  class: className,
  for: field,
  label,
  ui
} = defineProps<
  Restyled<typeof theme> & {
    label?: string
    /** The id of the field the label names. */
    for?: string
  }
>()
const classes = useSlotClasses(
  tv(theme),
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <div data-slot="root" data-panel-field-group :class="classes.root">
    <label v-if="label" data-slot="label" :for="field" :class="classes.label">
      {{ label }}
    </label>
    <div data-slot="container" :class="classes.container"><slot /></div>
  </div>
</template>
