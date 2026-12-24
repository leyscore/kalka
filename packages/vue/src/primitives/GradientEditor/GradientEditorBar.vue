<script setup lang="ts">
import { templateRef } from '@vueuse/core'
import { clamp } from 'es-toolkit/math'
import { shallowRef } from 'vue'

import type { GradientStop } from '@kalka/scene-graph'

interface GradientBar {
  /** The gradient as a CSS background. */
  barBackground: string
  stops: GradientStop[]
  activeStopIndex: number
  /** A class for the bar. */
  ui?: { bar?: string }
}
const { barBackground, stops, activeStopIndex, ui } = defineProps<GradientBar>()
const emit = defineEmits<{
  /** The stop follows the pointer, to a fraction of the bar. */
  dragStop: [index: number, position: number]
  selectStop: [index: number]
}>()

const barRef = templateRef<HTMLElement>('barRef')
const draggingIndex = shallowRef<number | null>(null)

/** Selects a stop and follows the pointer with it. The bar captures, so the drag can leave it. */
function stopPointerDown(index: number, event: PointerEvent) {
  emit('selectStop', index)
  draggingIndex.value = index
  barRef.value?.setPointerCapture(event.pointerId)
}

function dragTo(event: PointerEvent) {
  const bar = barRef.value
  const index = draggingIndex.value
  if (index === null || !bar?.hasPointerCapture(event.pointerId)) return
  const { left, width } = bar.getBoundingClientRect()
  emit('dragStop', index, clamp((event.clientX - left) / width, 0, 1))
}

function drop() {
  draggingIndex.value = null
}

const actions = { stopPointerDown }
defineExpose({ barRef })
</script>

<template>
  <div
    ref="barRef"
    :style="{ background: barBackground }"
    :class="ui?.bar"
    @pointerup="drop"
    @pointermove="dragTo"
  >
    <slot v-bind="{ stops, activeStopIndex, barBackground, draggingIndex, actions }" />
  </div>
</template>
