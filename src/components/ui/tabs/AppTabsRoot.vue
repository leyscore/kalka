<script setup lang="ts">
import { TabsRoot } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import { tabs } from '@/theme/tabs/tabs'

const props = withDefaults(
  defineProps<{
    orientation?: 'horizontal' | 'vertical'
    /** `manual` waits for Enter or Space before a focused tab shows its panel. */
    activationMode?: 'automatic' | 'manual'
    class?: HTMLAttributes['class']
    ui?: { root?: string }
  }>(),
  { orientation: 'horizontal', activationMode: 'automatic' }
)
const active = defineModel<string>({ required: true })
const classes = useSlotClasses(tabs, () => props.ui, () => ({ slot: 'root', class: props.class }))

/** Tabs are always named by strings here; Reka also allows numbers, which never occur. */
function activate(value: string | number) {
  if (typeof value === 'string') active.value = value
}
</script>

<template>
  <TabsRoot
    :model-value="active"
    :orientation="props.orientation"
    :activation-mode="props.activationMode"
    data-slot="root"
    :class="classes.root"
    @update:model-value="activate"
  >
    <slot />
  </TabsRoot>
</template>
