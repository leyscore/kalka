<script setup lang="ts">
import { computed } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import type { OkHCLColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import {
  ChannelSliderRoot,
  ChannelSliderThumb,
  ChannelSliderTrack,
  toPercent,
  useI18n
} from '@kalka/vue'

import ColorSliderRow from './ColorSliderRow.vue'

type Channel = keyof OkHCLColor

/** The four OkHCL channels, each a slider over what the color becomes along it. */
const { okhcl, color, thumbs, tracks } = defineProps<{
  okhcl: Required<OkHCLColor>
  /** The color as shown, which the alpha slider fades in. */
  color: Color
  thumbs: { okhclHue: Color; okhclChroma: Color; okhclLightness: Color }
  tracks: { okhclChroma: string; okhclLightness: string }
}>()
const emit = defineEmits<{ change: [channel: Channel, value: number] }>()
const { panels } = useI18n()

const HUE_TRACK =
  'background: linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000);'

/** Hue is in degrees; the other channels are fractions, shown and typed in percent. */
const sliders = computed(() => [
  {
    channel: 'h' as const,
    label: panels.value.hue,
    max: 360,
    thumb: thumbs.okhclHue,
    track: HUE_TRACK
  },
  {
    channel: 'c' as const,
    label: panels.value.chroma,
    max: 0.4,
    thumb: thumbs.okhclChroma,
    track: tracks.okhclChroma
  },
  {
    channel: 'l' as const,
    label: panels.value.lightness,
    max: 1,
    thumb: thumbs.okhclLightness,
    track: tracks.okhclLightness
  },
  {
    channel: 'a' as const,
    label: panels.value.alpha,
    max: 1,
    thumb: color,
    track: `background: linear-gradient(to right, transparent, ${colorToCSS({ ...color, a: 1 })})`
  }
])

const percentText = (value: number) => `${toPercent(value)}%`
</script>

<template>
  <ColorSliderRow
    v-for="{ channel, label, max, thumb, track } in sliders"
    :key="channel"
    v-slot="{ classes }"
    :label
    :value="channel === 'h' ? Math.round(okhcl.h) : toPercent(okhcl[channel])"
    :max="channel === 'h' ? max : toPercent(max)"
    :suffix="channel === 'h' ? undefined : '%'"
    :transparency="channel === 'a'"
    :data-test-id="`color-slider-okhcl-${channel}`"
    @change="emit('change', channel, channel === 'h' ? $event : $event / 100)"
  >
    <ChannelSliderRoot
      data-slot="slider"
      :class="classes.slider"
      :model-value="okhcl[channel]"
      :label
      :min="0"
      :max
      :step="channel === 'h' ? 1 : 0.001"
      :format-value-text="channel === 'h' ? undefined : percentText"
      @update:model-value="emit('change', channel, $event)"
    >
      <ChannelSliderTrack :class="classes.track" :style="track" />
      <ChannelSliderThumb :class="classes.thumb" :style="{ background: colorToCSS(thumb) }" />
    </ChannelSliderRoot>
  </ColorSliderRow>
</template>
