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
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child><slot name="trigger" /></DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent v-bind="{ side, align, sideOffset: 8 }" :class="panelClass">
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
