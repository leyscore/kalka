<script setup lang="ts">
import { computed } from 'vue'

import type { LayerAnimationPreset } from '@kalka/dom-css/export'
import { useMotionMessages, usePrototypeMessages } from '@kalka/vue'

import { TIME_STEP, type TimelineLayer } from '@/app/timeline/tracks'
import { timeline as timelineTheme } from '@/theme/timeline'

import { dragTime } from './drag'
import { across, seconds, useTimeline } from './timeline'

/** A layer and when it plays, as a bar to move in time and to pull longer by its end. */
const { layer } = defineProps<{ layer: TimelineLayer; selected: boolean }>()
const timeline = useTimeline()
const words = useMotionMessages()
const presets = usePrototypeMessages()
const ui = timelineTheme()

const presetName = computed(() => {
  const names: Record<LayerAnimationPreset, string> = {
    appear: presets.value.animationAppear,
    slide: presets.value.animationSlide,
    zoom: presets.value.animationZoom,
    blur: presets.value.animationBlur,
    rotate: presets.value.animationRotate,
    cascade: presets.value.animationCascade,
    marquee: presets.value.animationMarquee,
    parallax: presets.value.animationParallax
  }
  return layer.preset ? names[layer.preset.preset] : ''
})

const place = computed(() => {
  if (!layer.span) return null
  const { start, end } = layer.span
  const { value: length } = timeline.length
  return { left: across(start, length), width: across(end - start, length) }
})
const label = computed(() =>
  layer.span
    ? words.value.animationFrom({
        layer: layer.name,
        start: seconds(layer.span.start),
        end: seconds(layer.span.end)
      })
    : ''
)

function drag(event: PointerEvent, what: 'all' | 'end') {
  const span = layer.span
  timeline.select(layer.id)
  if (!span) return
  dragTime(event, timeline.length.value, (moved, isDone) => {
    const start = what === 'all' ? Math.max(0, span.start + moved) : span.start
    const lasts = span.end - span.start
    const end = what === 'all' ? start + lasts : Math.max(start + TIME_STEP, span.end + moved)
    timeline.dragSpan(layer.id, { start, end }, isDone)
  })
}

function nudge(event: KeyboardEvent, by: number) {
  if (!layer.span) return
  event.preventDefault()
  event.stopPropagation()
  const start = Math.max(0, layer.span.start + by)
  timeline.dragSpan(layer.id, { start, end: start + layer.span.end - layer.span.start }, true)
}
</script>

<template>
  <div
    :class="[ui.line(), ui.layer()]"
    :data-selected="selected || undefined"
    data-slot="timeline-layer"
  >
    <button type="button" :class="ui.name()" @click="timeline.select(layer.id)">
      <span :class="ui.nameText()">{{ layer.name }}</span>
    </button>
    <div data-slot="lane" :class="ui.lane()">
      <button
        v-if="place"
        type="button"
        data-slot="timeline-bar"
        :aria-label="label"
        :class="ui.bar()"
        :style="place"
        @pointerdown="drag($event, 'all')"
        @keydown.left="nudge($event, -TIME_STEP)"
        @keydown.right="nudge($event, TIME_STEP)"
      >
        <span :class="ui.barLabel()">{{ presetName }}</span>
        <span
          data-slot="timeline-bar-end"
          :class="ui.barEnd()"
          @pointerdown="drag($event, 'end')"
        />
      </button>
    </div>
  </div>
</template>
