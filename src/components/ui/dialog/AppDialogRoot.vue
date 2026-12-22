<script setup lang="ts">
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot } from 'reka-ui'
import { computed } from 'vue'

import { useDialogUI, type DialogUI, type DialogVariants } from './ui'

/**
 * The frame every app dialog sits in: portal, dimmed overlay and the content panel. Attributes
 * land on the panel, so a feature dialog can name it or add test hooks.
 */
defineOptions({ inheritAttrs: false })
const {
  height = 'auto',
  size = 'md',
  ui
} = defineProps<{
  size?: DialogVariants['size']
  height?: DialogVariants['height']
  ui?: DialogUI
}>()
const emit = defineEmits<{
  openAutoFocus: [event: Event]
  escapeKeyDown: [event: KeyboardEvent]
  pointerDownOutside: [event: Event]
  interactOutside: [event: Event]
}>()
const open = defineModel<boolean>('open', { default: false })
const classes = computed(() => useDialogUI(ui, { size: size, height: height }))
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay data-slot="dialog-overlay" :class="classes.overlay" />
      <DialogContent
        v-bind="$attrs"
        data-slot="dialog-content"
        :class="classes.content"
        @open-auto-focus="emit('openAutoFocus', $event)"
        @escape-key-down="emit('escapeKeyDown', $event)"
        @pointer-down-outside="emit('pointerDownOutside', $event)"
        @interact-outside="emit('interactOutside', $event)"
      >
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
