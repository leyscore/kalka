<script setup lang="ts">
import AppDialogRoot from './AppDialogRoot.vue'
import type { DialogFrameProps } from './ui'

interface AlertListeners {
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  onOverlayClick?: (event: MouseEvent) => void
}

/**
 * The frame of a dialog that needs an answer: a click outside does not close it, it only reports
 * `overlayClick` for the owner to decide. Small unless asked otherwise.
 */
const { size = 'sm' } = defineProps<DialogFrameProps & /* @vue-ignore */ AlertListeners>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <AppDialogRoot v-model:open="open" kind="alert-dialog" :size="size" :height="height" :ui="ui">
    <slot />
  </AppDialogRoot>
</template>
