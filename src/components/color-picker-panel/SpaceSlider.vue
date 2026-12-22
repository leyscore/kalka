<script setup lang="ts">
import { ColorSliderRoot, ColorSliderThumb, ColorSliderTrack } from 'reka-ui'
import type { Color as RekaColor, ColorChannel, ColorSpace } from 'reka-ui'

import ColorSliderRow from './ColorSliderRow.vue'

/** A channel of RGB, HSL or HSB, whose track Reka paints from the color itself. */
const { color, space, channel, step, thumb } = defineProps<{
  color: RekaColor
  space: ColorSpace
  channel: ColorChannel
  step?: number
  /** The CSS color under the thumb. */
  thumb: string
  label: string
  /** The channel's number beside the slider. */
  value: number
  max?: number
  suffix?: string
}>()
const emit = defineEmits<{ slide: [color: RekaColor]; change: [value: number] }>()
</script>

<template>
  <ColorSliderRow
    v-slot="{ classes }"
    :label
    :value
    :max
    :suffix
    :transparency="channel === 'alpha'"
    @change="emit('change', $event)"
  >
    <ColorSliderRoot
      data-slot="slider"
      :class="classes.slider"
      :color-space="space"
      :model-value="color"
      :channel
      :step
      @update:color="emit('slide', $event)"
    >
      <ColorSliderTrack :class="classes.track" />
      <ColorSliderThumb :class="classes.thumb" :style="{ background: thumb }" />
    </ColorSliderRoot>
  </ColorSliderRow>
</template>
