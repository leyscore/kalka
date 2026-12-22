<script setup lang="ts">
import { TabsTrigger } from 'reka-ui'

import { useTabsPart, type TabsPart } from './part'

const {
  class: className,
  disabled,
  ui,
  value
} = defineProps<
  TabsPart<'trigger' | 'icon' | 'label' | 'trailing'> & {
    value: string
    disabled?: boolean
  }
>()
const classes = useTabsPart('trigger', () => ({ ui, class: className }))
</script>

<template>
  <TabsTrigger :value="value" :disabled="disabled" data-slot="trigger" :class="classes.trigger">
    <span v-if="$slots.leading" data-slot="leading" :class="classes.icon">
      <slot name="leading" />
    </span>
    <span data-slot="label" :class="classes.label"><slot /></span>
    <span v-if="$slots.trailing" data-slot="trailing" :class="classes.trailing">
      <slot name="trailing" />
    </span>
  </TabsTrigger>
</template>
