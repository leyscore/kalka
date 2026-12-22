<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { normalizeClass, type HTMLAttributes } from 'vue'

import { PropertyGridRoot, type PropertyGridRootSlots } from '@kalka/vue'

import theme, { type PanelGridTheme } from '@/theme/panel/grid'

/** Fields side by side in the properties panel, with room for actions at the end. */
const {
  columns = 1,
  distribution = 'equal',
  class: className
} = defineProps<{
  /** `wide-first` gives the first field the room, such as a value beside its unit. */
  distribution?: keyof PanelGridTheme['variants']['distribution']
  columns?: keyof PanelGridTheme['variants']['columns']
  class?: HTMLAttributes['class']
}>()
defineSlots<PropertyGridRootSlots>()
const grid = tv(theme)
</script>

<template>
  <PropertyGridRoot
    :columns="columns"
    :distribution="distribution"
    :class="
      grid({ columns: columns, distribution: distribution, class: normalizeClass(className) })
    "
  >
    <slot />
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </PropertyGridRoot>
</template>
