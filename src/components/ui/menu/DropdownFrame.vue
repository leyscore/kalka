<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
  type DropdownMenuContentProps
} from 'reka-ui'

/** A menu under the control in its `trigger` slot; the default slot holds its rows. */
const { side, align, panelClass } = defineProps<{
  side?: DropdownMenuContentProps['side']
  align?: DropdownMenuContentProps['align']
  /** The classes of the open panel. */
  panelClass: string
}>()
const emit = defineEmits<{
  /** The menu is gone and focus is about to return to its trigger; preventing it leaves focus be. */
  closed: [event: Event]
}>()
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child><slot name="trigger" /></DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        v-bind="{ side, align, sideOffset: 8 }"
        :class="panelClass"
        @close-auto-focus="emit('closed', $event)"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
