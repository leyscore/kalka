<script setup lang="ts">
import { ContextMenuContent, ContextMenuPortal, ContextMenuRoot, ContextMenuTrigger } from 'reka-ui'

import { useMenuUI, type MenuUI } from './menu'

/**
 * The menu a right click opens on the element in the `area` slot. The default slot holds the rows
 * and gets the menu's `classes`; attributes go to the menu itself.
 */
defineOptions({ inheritAttrs: false })
const { ui } = defineProps<{ ui?: MenuUI }>()
const classes = useMenuUI(ui)
</script>

<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child><slot name="area" /></ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent v-bind="$attrs" :class="classes.content">
        <slot :classes="classes" />
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
