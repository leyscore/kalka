<script setup lang="ts">
import { computed } from 'vue'

import type { LayoutAlign, LayoutCounterAlign } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import AppSelect from '@/components/ui/select/AppSelect.vue'

import { alignmentLabels } from '../alignment/labels'
import LayoutAlignmentControl from '../alignment/LayoutAlignmentControl.vue'
import FlexGapField from './FlexGapField.vue'
import FlexSettingsPopover from './FlexSettingsPopover.vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const directions = computed(() => [
  { value: 'AUTO' as const, label: panels.value.auto },
  { value: 'LTR' as const, label: 'LTR' },
  { value: 'RTL' as const, label: 'RTL' }
])

/** An automatic gap spreads the layers along the flow, so only the other axis has a place. */
const alongFlow = (place: LayoutAlign) => (ctx.gapAuto ? 'SPACE_BETWEEN' : place)

const places = computed(() => {
  const { counterAxisAlign, primaryAxisAlign } = ctx.node
  // Text baseline alignment sits in the top row, as Figma shows it.
  const across = counterAxisAlign === 'BASELINE' ? 'MIN' : counterAxisAlign
  const labels = alignmentLabels(panels.value)
  return ctx.alignGrid.map(({ counter, primary }, index) => ({
    primary,
    counter,
    label: labels[index],
    active: counter === across && primaryAxisAlign === alongFlow(primary)
  }))
})

function place(primary: LayoutAlign, counter: LayoutCounterAlign) {
  ctx.setAlignment(alongFlow(primary), counter)
}
</script>

<template>
  <div class="mt-2">
    <div class="mb-1 flex items-center justify-between">
      <label class="text-[11px] text-muted">{{ panels.direction }}</label>
      <FlexSettingsPopover />
    </div>
    <AppSelect
      :model-value="ctx.layoutDirection"
      :options="directions"
      :label="panels.direction"
      @update:model-value="ctx.setLayoutDirection"
    />
  </div>
  <div class="mt-2 grid grid-cols-[78px_minmax(0,1fr)] items-start gap-3">
    <LayoutAlignmentControl
      data-test-id="layout-alignment-grid"
      :cells="places"
      :label="panels.alignment"
      @select="place"
    />
    <div class="flex min-w-0 flex-col gap-1.5">
      <FlexGapField axis="primary" />
      <FlexGapField v-if="ctx.node.layoutWrap === 'WRAP'" axis="counter" />
    </div>
  </div>
</template>
