<script setup lang="ts">
import { SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed } from 'vue'

import { TWEAK_RANGES, tweakTargetValue, type Color, type TweakKind } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import Tip from '@/components/ui/overlay/Tip.vue'
import { tweakSlider } from '@/theme/tweaks'

/**
 * One live tweak: a slider that rests at the design's own value, marked on the track. Every step
 * of a drag restyles the canvas with `update`; `commit` ends the drag; a double click goes back.
 */
const { kind, label, hint, modelValue, accent } = defineProps<{
  kind: TweakKind
  label: string
  hint: string
  modelValue: number
  /** The accent's own color, whose hues the accent track shows. */
  accent?: Color
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number]; commit: []; reset: [] }>()

const range = computed(() => TWEAK_RANGES[kind])
const isHue = computed(() => kind === 'accent')
const changed = computed(() => modelValue !== range.value.neutral)
const ui = computed(() => tweakSlider({ changed: changed.value, hue: isHue.value }))

const position = computed<number[]>({
  get: () => [modelValue],
  set: ([next]) => {
    if (next !== undefined) emit('update:modelValue', next)
  }
})

/** Where a value sits along the track, in percent. */
function at(value: number) {
  const { min, max } = range.value
  return ((value - min) / (max - min)) * 100
}

const originStyle = computed(() => ({ left: `${at(range.value.neutral)}%` }))
const rangeStyle = computed(() => {
  const from = at(range.value.neutral)
  const to = at(modelValue)
  return { left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }
})
/** The accent's hues around the circle, centred on its own color. */
const HUE_STOPS = [-180, -120, -60, 0, 60, 120, 180]
const hueStyle = computed(() => {
  const base = accent
  if (!base) return undefined
  const stops = HUE_STOPS.map((turn) => {
    const color = tweakTargetValue('accent', base, turn)
    return typeof color === 'number' ? '' : colorToCSS({ ...color, a: 1 })
  })
  return { background: `linear-gradient(to right, ${stops.join(', ')})` }
})

const display = computed(() => {
  if (isHue.value) {
    const turn = Math.round(modelValue)
    return turn > 0 ? `+${turn}°` : `${turn}°`
  }
  return `${Math.round(modelValue * 100)}%`
})
</script>

<template>
  <div :class="ui.root()" :data-tweak="kind">
    <span :class="ui.label()">{{ label }}</span>
    <Tip :label="hint">
      <SliderRoot
        v-model="position"
        :min="range.min"
        :max="range.max"
        :step="range.step"
        :class="ui.slider()"
        @value-commit="emit('commit')"
        @dblclick="emit('reset')"
      >
        <SliderTrack :class="ui.track()" :style="hueStyle">
          <span :class="ui.range()" :style="rangeStyle" aria-hidden="true" />
        </SliderTrack>
        <span :class="ui.origin()" :style="originStyle" aria-hidden="true" />
        <SliderThumb :class="ui.thumb()" :aria-label="label" />
      </SliderRoot>
    </Tip>
    <span :class="ui.value()">{{ display }}</span>
  </div>
</template>
