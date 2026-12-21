<script setup lang="ts">
import { PositionControlsRoot, useI18n } from '@kalka/vue'

import AlignToolbar from '@/components/properties/position/AlignToolbar.vue'
import PlacementField from '@/components/properties/position/PlacementField.vue'
import TransformButtons from '@/components/properties/position/TransformButtons.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/** Where the selected layers are; a single layer's size is in the layout section instead. */
const { panels } = useI18n()
</script>

<template>
  <PositionControlsRoot v-slot="{ actions, ...placed }">
    <PanelSection v-if="placed.active" :label="panels.position">
      <AlignToolbar :align="actions.align" />

      <PanelGrid :columns="2">
        <PlacementField field="x" :label="panels.xAxis" :value="placed.xValue" :edits="actions" />
        <PlacementField field="y" :label="panels.yAxis" :value="placed.yValue" :edits="actions" />
        <template v-if="placed.canPositionAbsolutely" #actions>
          <IconButton
            data-property="layoutPositioning"
            :label="panels.absolutePosition"
            :active="placed.absolute"
            @click="actions.toggleAbsolute()"
          >
            <icon-hugeicons-square-dashed class="size-3.5" />
          </IconButton>
        </template>
      </PanelGrid>

      <PanelGrid v-if="placed.isMulti" :columns="2" class="mt-1.5">
        <PlacementField
          field="width"
          :label="panels.width"
          :value="placed.wValue"
          :edits="actions"
        />
        <PlacementField
          field="height"
          :label="panels.height"
          :value="placed.hValue"
          :edits="actions"
        />
      </PanelGrid>

      <PanelGrid :columns="2" class="mt-1.5">
        <PlacementField
          field="rotation"
          :label="panels.rotation"
          :value="placed.rotationValue"
          :edits="actions"
        />
        <TransformButtons :flip="actions.flip" :rotate="actions.rotate" />
      </PanelGrid>
    </PanelSection>
  </PositionControlsRoot>
</template>
