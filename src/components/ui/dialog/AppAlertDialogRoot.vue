<script setup lang="ts">
import { AlertDialogContent, AlertDialogOverlay, AlertDialogPortal, AlertDialogRoot } from 'reka-ui'
import { computed } from 'vue'

import { useDialogUI, type DialogUI, type DialogVariants } from './ui'

/**
 * The frame of a dialog that needs an answer: unlike `AppDialogRoot`, a click outside does not
 * close it, it only reports `overlayClick` for the owner to decide.
 */
defineOptions({ inheritAttrs: false })
const props = withDefaults(
  defineProps<{
    size?: DialogVariants['size']
    height?: DialogVariants['height']
    ui?: DialogUI
  }>(),
  { size: 'sm', height: 'auto' }
)
const emit = defineEmits<{
  escapeKeyDown: [event: KeyboardEvent]
  overlayClick: [event: MouseEvent]
}>()
const open = defineModel<boolean>('open', { default: false })
const classes = computed(() => useDialogUI(props.ui, { size: props.size, height: props.height }))
</script>

<template>
  <AlertDialogRoot :open="open" @update:open="open = $event">
    <AlertDialogPortal>
      <AlertDialogOverlay
        data-slot="alert-dialog-overlay"
        :class="classes.overlay"
        @click="emit('overlayClick', $event)"
      />
      <AlertDialogContent
        v-bind="$attrs"
        data-slot="alert-dialog-content"
        :class="classes.content"
        @escape-key-down="emit('escapeKeyDown', $event)"
      >
        <slot />
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
