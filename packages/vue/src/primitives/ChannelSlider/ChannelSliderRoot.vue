<script setup lang="ts">
import { SliderRoot } from 'reka-ui'
import { computed, mergeProps } from 'vue'

import { provideChannelSlider } from '#vue/primitives/ChannelSlider/context'
import type {
  ChannelSliderRootProps,
  ChannelSliderRootSlotProps
} from '#vue/primitives/ChannelSlider/types'

/**
 * A slider over one channel of a color, for OkHCL, which Reka's own color slider cannot show.
 *
 * @deprecated-when-upstream Reka's ColorSlider replaces it once
 * https://github.com/unovue/reka-ui/issues/2798 is resolved.
 */
const {
  modelValue,
  label,
  as = 'span',
  asChild = false,
  min = 0,
  max = 100,
  step = 1,
  orientation = 'horizontal',
  disabled = false,
  inverted = false,
  formatValueText = String
} = defineProps<ChannelSliderRootProps>()
const emit = defineEmits<{
  'update:modelValue': [value: number]
  valueCommit: [value: number]
}>()
defineSlots<{ default?: (slider: ChannelSliderRootSlotProps) => unknown }>()
defineOptions({ inheritAttrs: false })

const range = computed(() => ({ min, max, step, disabled, orientation }))

/** Reka's slider has a list of thumbs; a channel has one, and an empty list reads as its minimum. */
const only = (values: number[] | undefined) => values?.[0] ?? min
const slider = computed(() => ({
  ...range.value,
  as,
  asChild,
  inverted,
  modelValue: [modelValue],
  'data-slot': 'root',
  'onUpdate:modelValue': (values: number[] | undefined) => emit('update:modelValue', only(values)),
  onValueCommit: (values: number[]) => emit('valueCommit', only(values))
}))

provideChannelSlider(
  computed(() => ({ value: modelValue, valueText: formatValueText(modelValue), label }))
)
</script>

<template>
  <SliderRoot v-bind="mergeProps($attrs, slider)">
    <slot v-bind="range" :value="modelValue" />
  </SliderRoot>
</template>
