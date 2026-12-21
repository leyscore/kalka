<script setup lang="ts">
import { RovingFocusGroup, ToggleGroupRoot } from 'reka-ui'
import { computed, mergeProps } from 'vue'

import { provideSegmentedControl } from '#vue/primitives/SegmentedControl/context'
import type {
  SegmentedControlRootProps,
  SegmentedControlRootSlots
} from '#vue/primitives/SegmentedControl/types'

const {
  mode = 'single',
  modelValue,
  orientation = 'horizontal',
  disabled = false,
  required = false,
  rovingFocus = true,
  loop = true
} = defineProps<SegmentedControlRootProps>()
const emit = defineEmits<{
  'update:modelValue': [value: string | string[] | undefined]
  action: [value: string]
}>()
defineSlots<SegmentedControlRootSlots>()
defineOptions({ inheritAttrs: false })

const isText = (value: unknown): value is string => typeof value === 'string'

function select(value: unknown) {
  if (mode === 'multiple') {
    if (Array.isArray(value)) emit('update:modelValue', value.filter(isText))
  } else if (isText(value)) {
    emit('update:modelValue', value)
  } else if (!required) {
    emit('update:modelValue', undefined)
  }
}

/** The toggle group's own selection; a value of the other mode's shape counts as none. */
const selection = computed(() => {
  if (mode === 'multiple') return Array.isArray(modelValue) ? modelValue : []
  return isText(modelValue) ? modelValue : undefined
})

const shared = computed(() => ({
  orientation,
  loop,
  'data-slot': 'root',
  'data-mode': mode
}))
const toggleGroup = computed(() => ({
  ...shared.value,
  type: mode === 'multiple' ? ('multiple' as const) : ('single' as const),
  modelValue: selection.value,
  disabled,
  required: required && mode === 'single',
  rovingFocus,
  'onUpdate:modelValue': select
}))

provideSegmentedControl({
  mode: computed(() => mode),
  modelValue: computed(() => modelValue),
  disabled: computed(() => disabled),
  selected: (item) => (Array.isArray(modelValue) ? modelValue.includes(item) : modelValue === item),
  activate: (item) => {
    if (!disabled) emit('action', item)
  }
})
</script>

<template>
  <RovingFocusGroup v-if="mode === 'action'" v-bind="{ ...$attrs, ...shared }" role="group">
    <slot :mode="mode" :model-value="modelValue" />
  </RovingFocusGroup>
  <!-- Keyed, since a toggle group keeps the kind of selection it was created with. -->
  <ToggleGroupRoot v-else :key="mode" v-bind="mergeProps($attrs, toggleGroup)">
    <slot :mode="mode" :model-value="modelValue" />
  </ToggleGroupRoot>
</template>
