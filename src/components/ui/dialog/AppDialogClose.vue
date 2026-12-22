<script setup lang="ts">
import { DialogClose } from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useDialogUI } from './ui'

/**
 * The dialog's close button, called Close unless told otherwise; a dialog that draws its own
 * header places it itself.
 */
const { ariaLabel, class: className } = defineProps<{ ariaLabel?: string; class?: string }>()
const { common } = useI18n()
const classes = computed(() => useDialogUI({ close: className }))
</script>

<template>
  <DialogClose as-child>
    <button
      type="button"
      data-slot="dialog-close"
      :aria-label="ariaLabel ?? common.close"
      :class="classes.close"
    >
      <slot><icon-hugeicons-x class="size-4" /></slot>
    </button>
  </DialogClose>
</template>
