<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'

import { useMenuUI, type MenuUI } from './menu'

/**
 * A menu that hangs under the button in its `trigger` slot, lined up with the button's end. The
 * default slot holds the rows and gets the menu's `classes`; attributes go to the menu itself.
 */
defineOptions({ inheritAttrs: false })
const {
  modal = true,
  present = true,
  triggerKey,
  ui
} = defineProps<{
  /** While open, keeps the pointer from what is behind. */
  modal?: boolean
  /** False takes the menu away at once, open or not. */
  present?: boolean
  /** Changes when another element takes the trigger's place, for the menu to hang from it. */
  triggerKey?: string
  ui?: MenuUI
}>()
const open = defineModel<boolean>('open', { default: false })
const classes = useMenuUI(ui)
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="modal">
    <DropdownMenuTrigger :key="triggerKey" as-child><slot name="trigger" /></DropdownMenuTrigger>
    <DropdownMenuPortal v-if="present">
      <DropdownMenuContent
        v-bind="$attrs"
        :class="classes.content"
        side="bottom"
        align="end"
        :side-offset="4"
      >
        <slot :classes="classes" />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
