<script setup lang="ts">
import { SliderTrack } from 'reka-ui'

import type { ChannelSliderPartProps } from '#vue/primitives/ChannelSlider/types'

const { as = 'span', asChild = false } = defineProps<ChannelSliderPartProps>()
</script>

<template>
  <SliderTrack v-bind="{ as, asChild }" data-slot="track"><slot /></SliderTrack>
</template>
