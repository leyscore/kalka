<script setup lang="ts">
import { DialogClose, DialogDescription, DialogTitle } from 'reka-ui'
import { computed } from 'vue'

import { useDialogUI, type DialogUI } from './ui'

/**
 * Title, optional description, header actions and the close button. A dialog whose layout
 * already shows its name can hide the title visually; it still names the dialog.
 */
const {
  showClose = true,
  titleVisuallyHidden = false,
  closeLabel,
  description,
  heading,
  ui
} = defineProps<{
  heading: string
  description?: string
  closeLabel?: string
  showClose?: boolean
  titleVisuallyHidden?: boolean
  ui?: DialogUI
}>()
const classes = computed(() => useDialogUI(ui))
</script>

<template>
  <header data-slot="dialog-header" :class="classes.header">
    <div :class="classes.heading">
      <DialogTitle
        data-slot="dialog-title"
        :data-visually-hidden="titleVisuallyHidden"
        :class="classes.title"
      >
        <slot name="title">{{ heading }}</slot>
      </DialogTitle>
      <DialogDescription
        v-if="description || $slots.description"
        data-slot="dialog-description"
        :class="classes.description"
      >
        <slot name="description">{{ description }}</slot>
      </DialogDescription>
    </div>
    <slot name="actions" />
    <DialogClose v-if="showClose" as-child>
      <button
        type="button"
        data-slot="dialog-close"
        :aria-label="closeLabel"
        :class="classes.close"
      >
        <slot name="close-icon"><icon-hugeicons-x class="size-4" /></slot>
      </button>
    </DialogClose>
  </header>
</template>
