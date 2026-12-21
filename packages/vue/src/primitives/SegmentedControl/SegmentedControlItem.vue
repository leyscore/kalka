<script setup lang="ts">
import { Primitive, RovingFocusItem, ToggleGroupItem } from 'reka-ui'
import { computed, mergeProps } from 'vue'

import { buttonElement } from '#vue/internal/part-attrs'
import { useSegmentedControl } from '#vue/primitives/SegmentedControl/context'
import type {
  SegmentedControlItemProps,
  SegmentedControlItemSlotProps,
  SegmentedControlItemSlots
} from '#vue/primitives/SegmentedControl/types'

const {
  value,
  disabled = false,
  as = 'button',
  asChild = false
} = defineProps<SegmentedControlItemProps>()
defineSlots<SegmentedControlItemSlots>()
defineOptions({ inheritAttrs: false })

const control = useSegmentedControl()
const item = computed<SegmentedControlItemSlotProps>(() => ({
  value,
  selected: control.selected(value),
  disabled: disabled || control.disabled.value,
  mode: control.mode.value
}))

/** What an action item needs of its own; a toggle item gets the rest from its group. */
const action = computed(() => ({
  ...buttonElement({ as, asChild }),
  disabled: item.value.disabled,
  'data-slot': 'item',
  'data-state': 'off',
  onClick: () => item.value.disabled || control.activate(value)
}))
</script>

<template>
  <RovingFocusItem v-if="item.mode === 'action'" :focusable="!item.disabled" as-child>
    <Primitive v-bind="mergeProps($attrs, action)">
      <slot v-bind="item" />
    </Primitive>
  </RovingFocusItem>
  <ToggleGroupItem
    v-else
    v-bind="{ ...$attrs, value, disabled: item.disabled, as, asChild }"
    data-slot="item"
  >
    <slot v-bind="item" />
  </ToggleGroupItem>
</template>
