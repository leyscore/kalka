<script setup lang="ts">
import type { SceneNode, Stroke } from '@kalka/scene-graph'
import { useI18n, useStrokeControls } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import StrokeSettingsPopover from './StrokeSettingsPopover.vue'

/** Where a layer's stroke sits on its edge and how thick it is, on every side or side by side. */
const { advanced, node, stroke } = defineProps<{
  stroke: Stroke
  node: SceneNode | null
  /** Offers dashes, ends and joins. */
  advanced: boolean
}>()
const emit = defineEmits<{ patch: [changes: Partial<Stroke>] }>()
const sidesOpen = defineModel<boolean>('sidesOpen', { required: true })

const { panels } = useI18n()
const { alignOptions, borderSides, borderWeight, currentAlign, ...controls } = useStrokeControls()

/** Opening the sides gives each one the stroke's weight; closing them goes back to one weight. */
function toggleSides() {
  if (!node) return
  const open = !sidesOpen.value
  sidesOpen.value = open
  if (open !== node.independentStrokeWeights) controls.selectSide(open ? 'CUSTOM' : 'ALL', node)
}
</script>

<template>
  <div class="mt-1 flex items-center gap-1.5">
    <AppSelect
      data-property="stroke-align"
      :label="panels.strokeType"
      :options="alignOptions"
      :model-value="currentAlign(node)"
      :ui="{ trigger: 'min-w-0 flex-1' }"
      @update:model-value="controls.updateAlign($event, node)"
    />
    <Tip :label="panels.strokeWeight">
      <NumberField
        v-if="!sidesOpen"
        class="w-16 flex-none"
        data-property="stroke-weight"
        icon="W"
        :model-value="stroke.weight"
        :min="0"
        @update:model-value="emit('patch', { weight: $event })"
      />
    </Tip>
    <StrokeSettingsPopover v-if="advanced" :stroke="stroke" @patch="emit('patch', $event)" />
    <IconButton
      class="size-[26px] shrink-0"
      data-property="stroke-sides"
      size="xs"
      :label="panels.strokeSides"
      :active="sidesOpen"
      @click="toggleSides"
    >
      <icon-hugeicons-layout-grid class="size-3.5" />
    </IconButton>
  </div>

  <div v-if="sidesOpen" class="mt-1.5 grid grid-cols-2 gap-1.5">
    <NumberField
      v-for="side in borderSides"
      :key="side"
      :data-property="`stroke-${side}-weight`"
      :label="side.charAt(0).toUpperCase()"
      :model-value="borderWeight(node, side)"
      :min="0"
      @update:model-value="controls.updateBorderWeight(side, $event, node)"
    />
  </div>
</template>
