<script setup lang="ts">
import { TabsTrigger } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import { tabs } from '@/theme/tabs/tabs'

const props = defineProps<{
  value: string
  disabled?: boolean
  class?: HTMLAttributes['class']
  ui?: { trigger?: string; icon?: string; label?: string; trailing?: string }
}>()
const classes = useSlotClasses(
  tabs,
  () => props.ui,
  () => ({ slot: 'trigger', class: props.class })
)
</script>

<template>
  <TabsTrigger
    :value="props.value"
    :disabled="props.disabled"
    data-slot="trigger"
    :class="classes.trigger"
  >
    <span v-if="$slots.leading" data-slot="leading" :class="classes.icon">
      <slot name="leading" />
    </span>
    <span data-slot="label" :class="classes.label"><slot /></span>
    <span v-if="$slots.trailing" data-slot="trailing" :class="classes.trailing">
      <slot name="trailing" />
    </span>
  </TabsTrigger>
</template>
