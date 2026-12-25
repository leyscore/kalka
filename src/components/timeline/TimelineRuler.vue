<script setup lang="ts">
import { computed } from 'vue'

import { useMotionMessages } from '@kalka/vue'

import { snapTime, TIME_STEP } from '@/app/timeline/tracks'
import { timeline as timelineTheme } from '@/theme/timeline'

import { across, seconds, useTimeline } from './timeline'

/** The seconds over the lanes. Pressing or dragging on them moves the playhead. */
const timeline = useTimeline()
const words = useMotionMessages()
const ui = timelineTheme()

/** A mark every half second, or more apart on a long timeline, about ten in all. */
const ticks = computed(() => {
  const { value: length } = timeline.length
  const step = [500, 1000, 2000, 5000, 10_000].find((size) => length / size <= 12) ?? 30_000
  return Array.from({ length: Math.floor(length / step) + 1 }, (_, index) => index * step)
})

function seek(event: PointerEvent) {
  const { currentTarget: ruler, clientX, buttons } = event
  if (buttons !== 1 || !(ruler instanceof HTMLElement)) return
  if (event.type === 'pointerdown') ruler.setPointerCapture(event.pointerId)
  const { left } = ruler.getBoundingClientRect()
  const share = (clientX - left - ruler.clientLeft) / ruler.clientWidth
  timeline.seek(snapTime(share * timeline.length.value, 10))
}

function step(event: KeyboardEvent, by: number) {
  event.preventDefault()
  event.stopPropagation()
  timeline.seek(snapTime(timeline.session.time + by))
}
</script>

<template>
  <div :class="[ui.line(), ui.ruler()]">
    <div :class="ui.corner()" />
    <div
      role="slider"
      tabindex="0"
      data-slot="ruler"
      :aria-label="words.playhead"
      :aria-valuemin="0"
      :aria-valuemax="timeline.length.value"
      :aria-valuenow="Math.round(timeline.session.time)"
      :aria-valuetext="seconds(timeline.session.time)"
      :class="ui.ticks()"
      @pointerdown="seek"
      @pointermove="seek"
      @keydown.left="step($event, -TIME_STEP)"
      @keydown.right="step($event, TIME_STEP)"
    >
      <span
        v-for="tick in ticks"
        :key="tick"
        :class="ui.tick()"
        :style="{ left: across(tick, timeline.length.value) }"
      >
        <span :class="ui.tickLabel()">{{ tick / 1000 }}</span>
      </span>
    </div>
  </div>
</template>
