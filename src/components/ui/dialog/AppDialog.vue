<script setup lang="ts">
import { computed, useSlots } from 'vue'

import AppDialogBody from './AppDialogBody.vue'
import AppDialogFooter from './AppDialogFooter.vue'
import AppDialogHeader from './AppDialogHeader.vue'
import AppDialogRoot from './AppDialogRoot.vue'
import type { DialogUI, DialogVariants } from './ui'

/**
 * A whole dialog from props and slots: header from `heading` and `description` (or a `header`
 * slot that replaces it), the default slot as body, the `footer` slot as button row.
 */
defineOptions({ inheritAttrs: false })
const {
  height = 'auto',
  showClose = true,
  size = 'md',
  closeLabel,
  description,
  heading,
  ui
} = defineProps<{
  heading?: string
  description?: string
  closeLabel?: string
  showClose?: boolean
  size?: DialogVariants['size']
  height?: DialogVariants['height']
  ui?: DialogUI
}>()
const open = defineModel<boolean>('open', { default: false })
const slots = useSlots()
const titled = computed(
  () => Boolean(heading || description) || Boolean(slots.title || slots.description || slots.header)
)
</script>

<template>
  <AppDialogRoot v-bind="$attrs" v-model:open="open" :size="size" :height="height" :ui="ui">
    <slot v-if="$slots.header" name="header" />
    <AppDialogHeader
      v-else-if="titled"
      :heading="heading ?? ''"
      :description="description"
      :close-label="closeLabel"
      :show-close="showClose"
      :ui="ui"
    >
      <template #title><slot name="title" /></template>
      <template #description><slot name="description" /></template>
      <template #actions><slot name="header-actions" /></template>
      <template #close-icon><slot name="close-icon" /></template>
    </AppDialogHeader>
    <AppDialogBody v-if="$slots.default" :ui="ui"><slot /></AppDialogBody>
    <AppDialogFooter v-if="$slots.footer" :ui="ui"><slot name="footer" /></AppDialogFooter>
  </AppDialogRoot>
</template>
