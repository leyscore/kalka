<script setup lang="ts">
import {
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from 'reka-ui'

/**
 * A menu row that opens more rows beside it, in a menu under a button or at the pointer alike.
 * The `lead` slot goes before the label; the default slot holds the rows, and attributes go to the
 * row itself.
 */
defineOptions({ inheritAttrs: false })
const { arrow = 'size-3', gap } = defineProps<{
  label: string
  disabled?: boolean
  row: string
  panel: string
  /** Classes of the arrow's size. */
  arrow?: string
  /** The space between the two menus. */
  gap?: number
}>()
</script>

<template>
  <DropdownMenuSub>
    <DropdownMenuSubTrigger v-bind="$attrs" :class="row" :disabled="disabled">
      <slot name="lead" />
      <span class="min-w-0 flex-1 truncate">{{ label }}</span>
      <icon-hugeicons-chevron-right :class="arrow" class="text-muted" />
    </DropdownMenuSubTrigger>
    <DropdownMenuPortal>
      <DropdownMenuSubContent :side-offset="gap" :collision-padding="8" :class="panel">
        <slot />
      </DropdownMenuSubContent>
    </DropdownMenuPortal>
  </DropdownMenuSub>
</template>
