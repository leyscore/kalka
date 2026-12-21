<script lang="ts">
import type { ClassValue } from 'tailwind-variants'
import type { VNode } from 'vue'

import type { ThemeUI } from '@/components/ui/styles'
import type { PanelHeaderTheme } from '@/theme/panel/header'

export interface PanelHeaderProps {
  /** The selection is a component: icon and title take the component colour. */
  component?: boolean
  class?: ClassValue
  ui?: ThemeUI<PanelHeaderTheme>
}

export interface PanelHeaderSlots {
  icon?(): VNode[]
  default(): VNode[]
  actions?(): VNode[]
}
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/panel/header'

/** The top of the properties panel: what is selected, with its icon and its actions. */
const { component = false, class: className, ui } = defineProps<PanelHeaderProps>()
defineSlots<PanelHeaderSlots>()
const header = tv(theme)
const classes = useSlotClasses(
  () => header({ component: component }),
  () => ui,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <header data-slot="root" :data-component="component ? '' : undefined" :class="classes.root">
    <div data-slot="icon" :class="classes.icon"><slot name="icon" /></div>
    <div data-slot="title" :class="classes.title"><slot /></div>
    <div v-if="$slots.actions" data-slot="actions" :class="classes.actions">
      <slot name="actions" />
    </div>
  </header>
</template>
