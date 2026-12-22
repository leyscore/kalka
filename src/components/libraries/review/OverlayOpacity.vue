<script setup lang="ts">
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { libraryReview } from '@/theme/libraries'

/** How much the updated version covers the current one, in percent. */
const opacity = defineModel<number>({ required: true })
const { panels } = useI18n()
const ui = libraryReview()

const thumbs = computed({
  get: () => [opacity.value],
  set: ([percent = opacity.value]) => {
    opacity.value = percent
  }
})
</script>

<template>
  <SliderRoot
    v-model="thumbs"
    :aria-label="panels.overlayOpacity"
    :class="ui.slider()"
    :max="100"
    :min="0"
    :step="1"
  >
    <SliderTrack :class="ui.track()"><SliderRange :class="ui.range()" /></SliderTrack>
    <SliderThumb :class="ui.thumb()" />
  </SliderRoot>
  <span :class="ui.percent()">{{ opacity }}%</span>
</template>
