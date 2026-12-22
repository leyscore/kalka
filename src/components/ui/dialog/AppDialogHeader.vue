<script setup lang="ts">
import { DialogDescription, DialogTitle } from 'reka-ui'
import { computed } from 'vue'

import AppDialogClose from './AppDialogClose.vue'
import { useDialogUI, type DialogHeadingProps, type DialogUI } from './ui'

/**
 * Title, optional description, header actions and the close button. A dialog whose layout
 * already shows its name can hide the title visually; it still names the dialog.
 */
const {
  showClose = true,
  titleVisuallyHidden = false,
  ui
} = defineProps<
  DialogHeadingProps & { heading: string; titleVisuallyHidden?: boolean; ui?: DialogUI }
>()
const classes = computed(() => useDialogUI(ui))
</script>

<template>
  <header data-slot="dialog-header" :class="classes.header">
    <div :class="classes.heading">
      <DialogTitle
        :class="classes.title"
        :data-visually-hidden="titleVisuallyHidden"
        data-slot="dialog-title"
      >
        <slot name="title">{{ heading }}</slot>
      </DialogTitle>
      <DialogDescription
        v-if="$slots.description || description"
        :class="classes.description"
        data-slot="dialog-description"
      >
        <slot name="description">{{ description }}</slot>
      </DialogDescription>
    </div>
    <slot name="actions" />
    <AppDialogClose v-if="showClose" :aria-label="closeLabel" :class="ui?.close">
      <slot name="close-icon"><icon-hugeicons-x class="size-4" /></slot>
    </AppDialogClose>
  </header>
</template>
