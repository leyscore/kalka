<script setup lang="ts">
import { clamp } from 'es-toolkit/math'
import { Primitive } from 'reka-ui'
import { computed, mergeProps } from 'vue'

import { colorToCSS, colorToHexRaw } from '@kalka/scene-graph/color'

import { presenceAttrs } from '#vue/internal/part-attrs'
import type {
  GradientEditorStopActions,
  GradientEditorStopEvents,
  GradientEditorStopProps,
  GradientEditorStopSlotProps,
  GradientEditorStopSlots
} from '#vue/primitives/GradientEditor/types'

const {
  index,
  stop,
  active,
  label,
  dragging,
  interactive = true,
  positionStep = 1,
  removable = true,
  as = 'div',
  asChild
} = defineProps<GradientEditorStopProps>()
const emit = defineEmits<GradientEditorStopEvents>()
defineSlots<GradientEditorStopSlots>()
defineOptions({ inheritAttrs: false })

const actions: GradientEditorStopActions = {
  select: () => emit('select', index),
  updatePosition: (percent) => emit('updatePosition', index, percent),
  updateColor: (hex) => emit('updateColor', index, hex),
  updateOpacity: (percent) => emit('updateOpacity', index, percent),
  remove: () => emit('remove', index)
}

const handle = computed<GradientEditorStopSlotProps>(() => ({
  stop,
  index,
  active,
  selected: active,
  dragging,
  positionPercent: Math.round(stop.position * 100),
  opacityPercent: Math.round(stop.color.a * 100),
  hex: colorToHexRaw(stop.color),
  css: colorToCSS(stop.color),
  actions
}))

/** Where a key sends the stop, in percent, or nothing for a key that does not move it. */
function keyTarget({ code, shiftKey }: KeyboardEvent): number | undefined {
  const from = handle.value.positionPercent
  const distance = shiftKey ? positionStep * 10 : positionStep
  switch (code) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return from - distance
    case 'ArrowRight':
    case 'ArrowUp':
      return from + distance
    case 'Home':
      return 0
    case 'End':
      return 100
    default:
      return undefined
  }
}

/** Keys the stop answers go no further: the canvas would nudge or delete the layer with them. */
function onKeydown(event: KeyboardEvent) {
  if (!interactive) return
  const removes = removable && (event.code === 'Delete' || event.code === 'Backspace')
  const target = keyTarget(event)
  if (!removes && target === undefined) return
  event.preventDefault()
  event.stopPropagation()
  if (target === undefined) actions.remove()
  else actions.updatePosition(clamp(target, 0, 100))
}

const slider = computed(() => {
  if (!interactive) return {}
  const { positionPercent } = handle.value
  return {
    role: 'slider',
    tabindex: 0,
    'aria-label': label ?? `Gradient stop ${index + 1}`,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': positionPercent,
    'aria-valuetext': `${positionPercent}%`
  }
})
const part = computed(() => ({
  as,
  asChild,
  ...presenceAttrs({ selected: active, dragging }),
  ...slider.value,
  'data-slot': 'stop',
  onClick: actions.select,
  onFocus: actions.select,
  onKeydown
}))
</script>

<template>
  <Primitive v-bind="mergeProps($attrs, part)">
    <slot v-bind="handle" />
  </Primitive>
</template>
