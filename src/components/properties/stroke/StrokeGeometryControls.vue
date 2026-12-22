<script setup lang="ts">
import { computed } from 'vue'

import type { StrokeCap } from '@kalka/scene-graph'
import {
  MIXED,
  useI18n,
  useStrokeControls,
  type EndPointCap,
  type EndPointSide,
  type MixedValue
} from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import StrokeShapeSegments from './StrokeShapeSegments.vue'

/** How a stroke ends and turns: its arrows, caps, joins and how far a sharp corner may reach. */
const { panels } = useI18n()
const controls = useStrokeControls()
const { cap, endCap, hasEndPoints, join, miterLimit, shaftCap, startCap } = controls

type EndChoice = EndPointCap | 'MIXED'

const ends = computed(() => [
  { side: 'start' as const, label: panels.value.strokeStartPoint, ...endMenu(startCap.value) },
  { side: 'end' as const, label: panels.value.strokeEndPoint, ...endMenu(endCap.value) }
])

/** The menu of one end. Layers with different ends add a row that says so and cannot be chosen. */
function endMenu(shown: MixedValue<EndPointCap>) {
  const options: { value: EndChoice; label: string; disabled?: boolean }[] = [
    ...controls.endPointOptions
  ]
  if (shown === MIXED)
    options.unshift({ value: 'MIXED', label: panels.value.mixed, disabled: true })
  const value: EndChoice = shown === MIXED ? 'MIXED' : shown
  return { value, options }
}

function setEnd(side: EndPointSide, value: EndChoice) {
  if (value !== 'MIXED') controls.setEndPoint(side, value)
}

/** A line or an open path keeps its arrows, so its cap only shapes the ends without one. */
function setCap(value: StrokeCap) {
  if (hasEndPoints.value) controls.setShaftCap(value)
  else controls.setCap(value)
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div v-if="hasEndPoints" class="grid grid-cols-2 gap-2">
      <PanelFieldGroup v-for="{ label, options, side, value } in ends" :key="side" :label="label">
        <AppSelect
          class="w-full"
          :data-property="`stroke-${side}-point`"
          :label="label"
          :options="options"
          :model-value="value"
          @update:model-value="setEnd(side, $event)"
        />
      </PanelFieldGroup>
    </div>
    <PanelFieldGroup :label="panels.strokeCap">
      <StrokeShapeSegments
        data-property="stroke-cap"
        :label="panels.strokeCap"
        :options="hasEndPoints ? controls.shaftCapOptions : controls.capOptions"
        :value="hasEndPoints ? shaftCap : cap"
        @choose="setCap"
      />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.strokeJoin">
      <StrokeShapeSegments
        data-property="stroke-join"
        :label="panels.strokeJoin"
        :options="controls.joinOptions"
        :value="join"
        @choose="controls.setJoin"
      />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.strokeMiterLimit">
      <NumberField
        data-property="stroke-miter-limit"
        :aria-label="panels.strokeMiterLimit"
        :model-value="miterLimit"
        :min="1"
        @update:model-value="controls.updateMiterLimit"
        @commit="controls.commitMiterLimit"
      >
        <template #icon><icon-hugeicons-triangle-right class="size-3" /></template>
      </NumberField>
    </PanelFieldGroup>
  </div>
</template>
