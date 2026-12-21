<script lang="ts">
import type { ClassValue } from 'tailwind-variants'

import type { PropertyGridRootSlots } from '@kalka/vue'

export interface PanelGridProps {
  columns?: 1 | 2 | 3
  /** `wide-first` gives the first field the room, such as a value beside its unit. */
  distribution?: 'equal' | 'wide-first'
  class?: ClassValue
}

export type PanelGridSlots = PropertyGridRootSlots
</script>

<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { PropertyGridRoot } from '@kalka/vue'

import theme from '@/theme/panel/grid'

/** Fields side by side in the properties panel, with room for actions at the end. */
const props = withDefaults(defineProps<PanelGridProps>(), { columns: 1, distribution: 'equal' })
defineSlots<PanelGridSlots>()
const grid = tv(theme)
</script>

<template>
  <PropertyGridRoot
    :columns="props.columns"
    :distribution="props.distribution"
    :class="grid({ columns: props.columns, distribution: props.distribution, class: props.class })"
  >
    <slot />
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </PropertyGridRoot>
</template>
