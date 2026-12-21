<script setup lang="ts">
import { Primitive } from 'reka-ui'
import { computed, mergeProps } from 'vue'

import { buttonElement } from '#vue/internal/part-attrs'
import { useBindableValue } from '#vue/primitives/BindableValue/context'
import type { BindableValueTriggerProps } from '#vue/primitives/BindableValue/types'

const { as = 'button', asChild = false } = defineProps<BindableValueTriggerProps>()
defineOptions({ inheritAttrs: false })

const { open, stateAttrs, slotProps, actions } = useBindableValue()
const trigger = computed(() => ({
  ...stateAttrs.value,
  ...buttonElement({ as, asChild }),
  'aria-haspopup': 'listbox' as const,
  'aria-expanded': open.value,
  'data-slot': 'trigger',
  onClick: actions.togglePicker
}))
</script>

<template>
  <Primitive v-bind="mergeProps($attrs, trigger)">
    <slot v-bind="slotProps" />
  </Primitive>
</template>
