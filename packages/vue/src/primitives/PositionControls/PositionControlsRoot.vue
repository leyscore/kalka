<script setup lang="ts">
import { MIXED } from '#vue/controls/node-props/use'
import { usePosition } from '#vue/controls/position/use'
import { slotModel } from '#vue/internal/slot-model'

const position = usePosition()
const { prop, panelProp } = position

/** What each field shows: the value every selected layer has, or the mixed sentinel. */
const fields = {
  xValue: panelProp('x'),
  yValue: panelProp('y'),
  wValue: prop('width'),
  hValue: prop('height'),
  rotationValue: panelProp('rotation')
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
