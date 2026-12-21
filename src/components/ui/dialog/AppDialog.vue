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
const props = withDefaults(
  defineProps<{
    heading?: string
    description?: string
    closeLabel?: string
    showClose?: boolean
    size?: DialogVariants['size']
    height?: DialogVariants['height']
    ui?: DialogUI
  }>(),
  { showClose: true, size: 'md', height: 'auto' }
)
const open = defineModel<boolean>('open', { default: false })
const slots = useSlots()
const titled = computed(
  () =>
    Boolean(props.heading || props.description) ||
    Boolean(slots.title || slots.description || slots.header)
)
</script>

<template>
  <AppDialogRoot
    v-bind="$attrs"
    v-model:open="open"
    :size="props.size"
    :height="props.height"
    :ui="props.ui"
  >
    <slot v-if="$slots.header" name="header" />
    <AppDialogHeader
      v-else-if="titled"
      :heading="props.heading ?? ''"
      :description="props.description"
      :close-label="props.closeLabel"
      :show-close="props.showClose"
      :ui="props.ui"
    >
      <template #title><slot name="title" /></template>
      <template #description><slot name="description" /></template>
      <template #actions><slot name="header-actions" /></template>
      <template #close-icon><slot name="close-icon" /></template>
    </AppDialogHeader>
    <AppDialogBody v-if="$slots.default" :ui="props.ui"><slot /></AppDialogBody>
    <AppDialogFooter v-if="$slots.footer" :ui="props.ui"><slot name="footer" /></AppDialogFooter>
  </AppDialogRoot>
</template>
