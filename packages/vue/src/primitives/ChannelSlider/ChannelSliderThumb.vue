<script setup lang="ts">
import { SliderThumb } from 'reka-ui'

import { useChannelSlider } from '#vue/primitives/ChannelSlider/context'
import type {
  ChannelSliderPartProps,
  ChannelSliderThumbSlotProps
} from '#vue/primitives/ChannelSlider/types'

const { as = 'span', asChild = false } = defineProps<ChannelSliderPartProps>()
defineSlots<{ default?: (thumb: ChannelSliderThumbSlotProps) => unknown }>()

const channel = useChannelSlider()
</script>

<template>
  <SliderThumb
    v-bind="{ as, asChild }"
    :aria-label="channel.label"
    :aria-valuetext="channel.valueText"
    data-slot="thumb"
  >
    <slot v-bind="channel" />
  </SliderThumb>
</template>
