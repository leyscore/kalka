<script setup lang="ts">
import { useAppearance } from '#vue/controls/appearance/use'
import { slotModel } from '#vue/internal/slot-model'
import {
  APPEARANCE_STATE,
  type AppearanceControlsRootSlots
} from '#vue/primitives/AppearanceControls/types'

defineSlots<AppearanceControlsRootSlots>()

const { state, actions } = slotModel(useAppearance(), APPEARANCE_STATE, [
  'updateProp',
  'commitProp',
  'toggleVisibility',
  'setBlendMode',
  'previewBlendMode',
  'toggleIndependentCorners',
  'updateUniformRadius',
  'commitUniformRadius',
  'updateCornerProp',
  'commitCornerProp',
  'updatePointCount',
  'commitPointCount',
  'updateStarRatio',
  'commitStarRatio'
])
</script>

<template>
  <slot v-bind="state" :actions="actions" />
</template>
