<script setup lang="ts">
import {
  AlertDialogContent,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot
} from 'reka-ui'
import { computed } from 'vue'

import { useDialogUI, type DialogFrameProps } from './ui'

/** What Reka reports from the panel; the listeners reach it with the other attributes. */
interface PanelListeners {
  onOpenAutoFocus?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  onPointerDownOutside?: (event: Event) => void
  onInteractOutside?: (event: Event) => void
}

/** Reka's parts for a dialog that a click outside closes, and for one that waits for an answer. */
const KINDS = {
  dialog: {
    root: DialogRoot,
    portal: DialogPortal,
    overlay: DialogOverlay,
    content: DialogContent
  },
  'alert-dialog': {
    root: AlertDialogRoot,
    portal: AlertDialogPortal,
    overlay: AlertDialogOverlay,
    content: AlertDialogContent
  }
}

/**
 * The frame every app dialog sits in: portal, dimmed overlay and the panel. Attributes land on
 * the panel, so a feature dialog can name it or add test hooks.
 */
defineOptions({ inheritAttrs: false })
const {
  kind = 'dialog',
  height = 'auto',
  size = 'md',
  ui
} = defineProps<
  DialogFrameProps & { kind?: keyof typeof KINDS } & /* @vue-ignore */ PanelListeners
>()
/** A click beside the panel. It closes a `dialog`; an `alert-dialog` leaves it to its owner. */
const emit = defineEmits<{ overlayClick: [event: MouseEvent] }>()
const open = defineModel<boolean>('open', { default: false })

const reka = computed(() => KINDS[kind])
const classes = computed(() => useDialogUI(ui, { size: size, height: height }))
</script>

<template>
  <component :is="reka.root" v-model:open="open">
    <component :is="reka.portal">
      <component
        :is="reka.overlay"
        :data-slot="`${kind}-overlay`"
        :class="classes.overlay"
        @click="emit('overlayClick', $event)"
      />
      <component
        :is="reka.content"
        v-bind="$attrs"
        :data-slot="`${kind}-content`"
        :class="classes.content"
      >
        <slot />
      </component>
    </component>
  </component>
</template>
