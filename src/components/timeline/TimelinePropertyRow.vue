<script setup lang="ts">
import { computed } from 'vue'

import type { MotionKey, MotionProperty } from '@kalka/dom-css/export'
import { useMotionMessages } from '@kalka/vue'

import { TIME_STEP, trackOf, valueAt, type TimelineLayer } from '@/app/timeline/tracks'
import NumberField from '@/components/inputs/NumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { timeline as timelineTheme } from '@/theme/timeline'

import { laneCurve } from './curve'
import { dragTime } from './drag'
import { across, seconds, useTimeline } from './timeline'
import TimelineCurve from './TimelineCurve.vue'

/**
 * One property of the selected layer: its value at the playhead, which sets a key there when it is
 * changed, and its keys along the lane.
 */
const { layer, property } = defineProps<{ layer: TimelineLayer; property: MotionProperty }>()
const timeline = useTimeline()
const words = useMotionMessages()
const ui = timelineTheme()

/** How each property's number is shown: a share as a percentage, the rest in its unit. */
const FIELDS: Record<MotionProperty, { unit: string; shows: number; min?: number; max?: number }> =
  {
    opacity: { unit: '%', shows: 100, min: 0, max: 100 },
    position: { unit: '', shows: 1 },
    scale: { unit: '%', shows: 100, min: 0 },
    rotation: { unit: '°', shows: 1 },
    blur: { unit: 'px', shows: 1, min: 0 }
  }
const AXES = ['X', 'Y']

const field = computed(() => FIELDS[property])
const name = computed(() => words.value[property])
const keys = computed(() => trackOf(layer.tracks, property)?.keys ?? [])
const now = computed(() => Math.round(timeline.session.time))
const value = computed(() => valueAt(layer.tracks, property, now.value))
const numbers = computed(() =>
  value.value.map((part) => Math.round(part * field.value.shows * 10) / 10)
)
const isKeyHere = computed(() => keys.value.some(({ time }) => time === now.value))

const curve = computed(() => laneCurve(trackOf(layer.tracks, property)))

function setNumber(index: number, number: number) {
  const changed = value.value.map((part, at) => (at === index ? number / field.value.shows : part))
  timeline.putKey(layer, property, changed)
}

function toggleKey() {
  if (isKeyHere.value) timeline.takeKey(layer, { property, time: now.value })
  else timeline.putKey(layer, property, value.value)
}

const isChosen = ({ time }: MotionKey) =>
  timeline.chosen.value?.property === property && timeline.chosen.value.time === time

function choose({ time }: MotionKey) {
  timeline.chosen.value = { property, time }
  timeline.seek(time)
}

function drag(event: PointerEvent, key: MotionKey) {
  choose(key)
  dragTime(event, timeline.length.value, (moved, isDone) => {
    timeline.dragKey(layer.id, { property, time: key.time }, Math.max(0, key.time + moved), isDone)
  })
}

function press(event: KeyboardEvent, key: MotionKey) {
  const by = { ArrowLeft: -TIME_STEP, ArrowRight: TIME_STEP }[event.key]
  const removes = event.key === 'Delete' || event.key === 'Backspace'
  if (!by && !removes) return
  // The canvas would nudge or delete the layer itself.
  event.preventDefault()
  event.stopPropagation()
  if (removes) timeline.takeKey(layer, { property, time: key.time })
  else if (by)
    timeline.dragKey(layer.id, { property, time: key.time }, Math.max(0, key.time + by), true)
}
</script>

<template>
  <div
    :class="[ui.line(), ui.property()]"
    data-slot="timeline-property"
    :data-property="property"
    :data-still="keys.length === 0 || undefined"
  >
    <div :class="ui.setting()">
      <span :class="ui.settingName()">{{ name }}</span>
      <NumberField
        v-for="(number, index) in numbers"
        :key="index"
        :class="ui.number()"
        :aria-label="numbers.length > 1 ? `${name} ${AXES[index]}` : name"
        :icon="numbers.length > 1 ? AXES[index] : undefined"
        :model-value="number"
        :min="field.min"
        :max="field.max"
        :suffix="field.unit"
        :inherit-binding="false"
        @commit="setNumber(index, $event)"
      />
      <IconButton
        :class="ui.toggle()"
        :label="isKeyHere ? words.removeKey({ property: name }) : words.addKey({ property: name })"
        :active="isKeyHere"
        @click="toggleKey"
      >
        <icon-hugeicons-keyframe-remove v-if="isKeyHere" class="size-3.5" />
        <icon-hugeicons-keyframe-add v-else class="size-3.5" />
      </IconButton>
    </div>
    <div data-slot="lane" :class="ui.lane()">
      <TimelineCurve
        v-if="curve.path"
        :class="ui.curve()"
        :path="curve.path"
        :length="timeline.length.value"
      />
      <button
        v-for="(key, index) in keys"
        :key="index"
        type="button"
        data-slot="timeline-key"
        :data-selected="isChosen(key) || undefined"
        :aria-label="words.keyAt({ property: name, time: seconds(key.time) })"
        :class="ui.key()"
        :style="{
          left: across(key.time, timeline.length.value),
          top: `${curve.heights[index]}%`
        }"
        @click="choose(key)"
        @pointerdown="drag($event, key)"
        @keydown="press($event, key)"
      />
    </div>
  </div>
</template>
