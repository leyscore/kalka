<script setup lang="ts">
import { TabsRoot } from 'reka-ui'

import { useTabsPart, type TabsPart } from './part'

const {
  activationMode = 'automatic',
  orientation = 'horizontal',
  class: className,
  ui
} = defineProps<
  TabsPart<'root'> & {
    orientation?: 'horizontal' | 'vertical'
    /** `manual` waits for Enter or Space before a focused tab shows its panel. */
    activationMode?: 'automatic' | 'manual'
  }
>()
const active = defineModel<string>({ required: true })
const classes = useTabsPart('root', () => ({ ui, class: className }))

/** Tabs are always named by strings here; Reka also allows numbers, which never occur. */
function activate(value: string | number) {
  if (typeof value === 'string') active.value = value
}
</script>

<template>
  <TabsRoot
    :model-value="active"
    :orientation="orientation"
    :activation-mode="activationMode"
    data-slot="root"
    :class="classes.root"
    @update:model-value="activate"
  >
    <slot />
  </TabsRoot>
</template>
