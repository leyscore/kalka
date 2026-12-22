<script setup lang="ts">
import AppDialogBody from './AppDialogBody.vue'
import AppDialogFooter from './AppDialogFooter.vue'
import AppDialogHeader from './AppDialogHeader.vue'
import AppDialogRoot from './AppDialogRoot.vue'
import type { DialogFrameProps, DialogHeadingProps } from './ui'

/**
 * A whole dialog from props and slots: header from `heading` and `description` (or a `header`
 * slot that replaces it), the default slot as body, the `footer` slot as button row.
 */
defineOptions({ inheritAttrs: false })
const {
  height = 'auto',
  showClose = true,
  size = 'md'
} = defineProps<DialogFrameProps & DialogHeadingProps & { heading?: string }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <AppDialogRoot v-bind="$attrs" v-model:open="open" :size="size" :height="height" :ui="ui">
    <slot name="header">
      <AppDialogHeader
        v-if="heading || description || $slots.title || $slots.description"
        v-bind="{ description, closeLabel, showClose, ui }"
        :heading="heading ?? ''"
      >
        <template #title><slot name="title" /></template>
        <template #description><slot name="description" /></template>
        <template #close-icon><slot name="close-icon" /></template>
        <template #actions><slot name="header-actions" /></template>
      </AppDialogHeader>
    </slot>
    <AppDialogBody v-if="$slots.default" :ui="ui"><slot /></AppDialogBody>
    <AppDialogFooter v-if="$slots.footer" :ui="ui"><slot name="footer" /></AppDialogFooter>
  </AppDialogRoot>
</template>
