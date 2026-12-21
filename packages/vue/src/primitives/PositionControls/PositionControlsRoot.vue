<script setup lang="ts">
import { computed } from 'vue'

import { MIXED } from '#vue/controls/node-props/use'
import { usePosition } from '#vue/controls/position/use'
import { slotModel } from '#vue/internal/slot-model'

const position = usePosition()
const { isMulti, prop, panelProp } = position

/** A field shows the layer's own value, or with several layers the one they share, if any. */
const field = (key: 'x' | 'y' | 'rotation') => {
  const shared = panelProp(key)
  const own = position[key]
  return computed(() => (isMulti.value ? shared.value : own.value))
}
const fields = {
  xValue: field('x'),
  yValue: field('y'),
  wValue: prop('width'),
  hValue: prop('height'),
  rotationValue: field('rotation')
}

const { state, actions } = slotModel(
  { ...position, ...fields, mixed: MIXED },
  [
    'active',
    'isMulti',
    'ids',
    'xValue',
    'yValue',
    'wValue',
    'hValue',
    'rotationValue',
    'canPositionAbsolutely',
    'absolute',
    'mixed'
  ],
  ['updateProp', 'commitProp', 'cancelProp', 'align', 'flip', 'rotate', 'toggleAbsolute']
)
</script>

<template>
  <slot v-bind="state" :actions="actions" />
</template>
