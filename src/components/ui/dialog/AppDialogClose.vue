<script setup lang="ts">
import { DialogClose } from 'reka-ui'
import { computed } from 'vue'

import { useDialogUI } from './ui'

/** A close button for dialogs that draw their own header. */
const props = defineProps<{ ariaLabel: string; class?: string }>()
const classes = computed(() => useDialogUI({ close: props.class }))
</script>

<template>
  <DialogClose as-child>
    <button type="button" data-slot="dialog-close" :aria-label="props.ariaLabel" :class="classes.close">
      <slot><icon-hugeicons-x class="size-4" /></slot>
    </button>
  </DialogClose>
</template>
