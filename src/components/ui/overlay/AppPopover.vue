<script setup lang="ts">
import {
  PopoverAnchor,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
  type PopoverContentProps
} from 'reka-ui'

/**
 * A panel that floats beside the button in its `trigger` slot. An `anchor` slot takes its place
 * when the panel stands beside something larger, which then holds a `PopoverTrigger` of its own.
 * Attributes go to the panel.
 */
defineOptions({ inheritAttrs: false })
const {
  offset = 8,
  present = true,
  surface,
  side = 'bottom',
  align = 'center'
} = defineProps<{
  side?: PopoverContentProps['side']
  align?: PopoverContentProps['align']
  /** The gap to what it stands beside. */
  offset?: number
  /** False takes the panel away at once, open or not, as when its data is gone. */
  present?: boolean
  /** The panel's classes, from `usePopoverUI` or a theme of its own. */
  surface: string
}>()
defineSlots<{ trigger?(): unknown; anchor?(): unknown; default?(): unknown }>()
const open = defineModel<boolean>('open', { default: false })
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverAnchor v-if="$slots.anchor" as-child><slot name="anchor" /></PopoverAnchor>
    <PopoverTrigger v-else as-child><slot name="trigger" /></PopoverTrigger>
    <PopoverPortal v-if="present">
      <PopoverContent
        v-bind="$attrs"
        :side="side"
        :align="align"
        :side-offset="offset"
        :class="surface"
      >
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
