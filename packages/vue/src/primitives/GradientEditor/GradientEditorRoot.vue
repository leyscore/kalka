<script setup lang="ts">
import { toRef } from 'vue'

import type { Fill } from '@kalka/scene-graph'

import { slotModel } from '#vue/internal/slot-model'
import { useGradientStops } from '#vue/primitives/GradientEditor/useGradientStops'

const { fill } = defineProps<{ fill: Fill }>()
const emit = defineEmits<{ update: [fill: Fill] }>()
/** The selected stop, shared with an owner that also shows the stops elsewhere, as on the canvas. */
const activeStopIndex = defineModel<number>('activeStopIndex', { default: 0 })

const { state, actions } = slotModel(
  useGradientStops(
    toRef(() => fill),
    (next) => emit('update', next),
    activeStopIndex
  ),
  ['stops', 'subtype', 'subtypes', 'activeStopIndex', 'activeColor', 'barBackground'],
  [
    'setSubtype',
    'setSpread',
    'setFocus',
    'selectStop',
    'addStop',
    'removeStop',
    'updateStopPosition',
    'updateStopColor',
    'updateStopOpacity',
    'updateActiveColor',
    'dragStop'
  ]
)
</script>

<template>
  <slot v-bind="state" :actions="actions" />
</template>
