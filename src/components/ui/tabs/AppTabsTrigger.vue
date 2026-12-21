<script setup lang="ts">
import { TabsTrigger } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import { tabs } from '@/theme/tabs/tabs'

const {
  class: className,
  disabled,
  ui,
  value
} = defineProps<{
  value: string
  disabled?: boolean
  class?: HTMLAttributes['class']
  ui?: { trigger?: string; icon?: string; label?: string; trailing?: string }
}>()
const classes = useSlotClasses(
  tabs,
  () => ui,
  () => ({ slot: 'trigger', class: className })
)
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
