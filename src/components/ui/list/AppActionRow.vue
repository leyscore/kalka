<script setup lang="ts">
import type { HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import { actionRow } from '@/theme/list/action-row'

/**
 * A full-width button laid out as a list row: an icon, a label with an optional description
 * under it, and something on the trailing edge such as a chevron or a count.
 */
const {
  class: className,
  disabled,
  ui
} = defineProps<{
  disabled?: boolean
  class?: HTMLAttributes['class']
  ui?: Partial<Record<'root' | 'leading' | 'body' | 'label' | 'description' | 'trailing', string>>
}>()

const classes = useSlotClasses(
  actionRow,
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <button type="button" :disabled="disabled" data-slot="action-row" :class="classes.root">
    <span v-if="$slots.leading" data-slot="leading" :class="classes.leading">
      <slot name="leading" />
    </span>
    <span data-slot="body" :class="classes.body">
      <span data-slot="label" :class="classes.label"><slot /></span>
      <span v-if="$slots.description" data-slot="description" :class="classes.description">
        <slot name="description" />
      </span>
    </span>
    <span v-if="$slots.trailing" data-slot="trailing" :class="classes.trailing">
      <slot name="trailing" />
    </span>
  </button>
</template>
