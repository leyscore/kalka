<script setup lang="ts">
import { ref } from 'vue'

import { applySolidStrokeColor, applyStrokePaint, useOkHCL, useStrokeControls } from '@kalka/vue'

import ListSection from '@/components/properties/item-list/ListSection.vue'
import { topFirst } from '@/components/properties/item-list/order'
import { paintOkHCL } from '@/components/properties/paint/okhcl'
import PaintRow from '@/components/properties/paint/PaintRow.vue'

import StrokeSettingsPopover from './StrokeSettingsPopover.vue'
import StrokeWeight from './StrokeWeight.vue'

const controls = useStrokeControls()
const { advancedActive } = controls
const okhcl = useOkHCL()
/** Kept here so that the four sides stay open from one layer to the next. */
const sidesOpen = ref(false)
</script>

<template>
  <ListSection
    v-slot="{ actions, activeNode, flush, isMixed, items, rows, selectedNodeIds }"
    list="strokes"
    :create="() => controls.defaultStroke"
  >
    <PaintRow
      v-for="{ item: stroke, index } in topFirst(rows)"
      :key="`${index}:${stroke.visible ? 'visible' : 'hidden'}`"
      list="strokes"
      :paint="stroke"
      :index="index"
      :node-ids="selectedNodeIds"
      :okhcl="paintOkHCL(okhcl, activeNode, 'strokes', index)"
      :flush="flush"
      @replace="actions.update(index, applyStrokePaint(stroke, $event))"
      @recolor="actions.patch(index, applySolidStrokeColor($event))"
      @opacity="actions.patch(index, { opacity: $event })"
    />

    <!-- A shared style stands in for the paints only: weight and placement stay. -->
    <StrokeWeight
      v-if="!isMixed && items.length > 0"
      v-model:sides-open="sidesOpen"
      :stroke="items[0]"
      :node="activeNode"
      :advanced="advancedActive"
      @patch="actions.patch(0, $event)"
    />
    <StrokeSettingsPopover v-else-if="isMixed && advancedActive" />
  </ListSection>
</template>
