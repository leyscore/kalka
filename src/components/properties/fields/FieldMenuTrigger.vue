<script setup lang="ts">
import { SelectTrigger } from 'reka-ui'
import { tv } from 'tailwind-variants'

import theme from '@/theme/panel/field-menu'

/** The chevron at the end of a field that opens its `FieldMenu`, after what the menu has set. */
const { anchor, label, text } = defineProps<{
  label: string
  /** A short name of the current choice, such as Hug. */
  text?: string
  /** What the menu lines up with instead of this button. */
  anchor?: HTMLElement
}>()
const { trigger } = tv(theme)()
</script>

<template>
  <!-- Pressing the button must not start dragging the field's number. -->
  <SelectTrigger
    :aria-label="label"
    :reference="anchor"
    :class="trigger({ class: text === undefined ? '' : 'px-1.5' })"
    @pointerdown.stop
  >
    <span v-if="text">{{ text }}</span>
    <icon-hugeicons-chevron-down class="size-3" />
  </SelectTrigger>
</template>
