<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
  type DropdownMenuContentProps
} from 'reka-ui'

import { useMenuUI, type MenuUI } from './menu'

/**
 * A menu that hangs from the button in its `trigger` slot: under it, lined up with its end,
 * unless told otherwise. The default slot holds the rows and gets the menu's `classes`; attributes go to the menu itself.
 */
defineOptions({ inheritAttrs: false })
const {
  align = 'end',
  modal = true,
  offset = 4,
  present = true,
  side = 'bottom',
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
  side?: DropdownMenuContentProps['side']
  align?: DropdownMenuContentProps['align']
  /** The gap to the button. */
  offset?: number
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
        :side="side"
        :align="align"
        :side-offset="offset"
      >
        <slot :classes="classes" />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
