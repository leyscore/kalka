<script setup lang="ts">
import { templateRef } from '@vueuse/core'
import { clamp } from 'es-toolkit/math'
import { shallowRef } from 'vue'

import type { GradientStop } from '@kalka/scene-graph'

const { stops, activeStopIndex, barBackground, ui } = defineProps<{
  stops: GradientStop[]
  activeStopIndex: number
  barBackground: string
  ui?: { bar?: string }
}>()
const emit = defineEmits<{
  selectStop: [index: number]
  dragStop: [index: number, position: number]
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
    :class="ui?.bar"
    :style="{ background: barBackground }"
    @pointermove="dragTo"
    @pointerup="drop"
  >
    <slot v-bind="{ stops, activeStopIndex, barBackground, draggingIndex, actions }" />
  </div>
</template>
