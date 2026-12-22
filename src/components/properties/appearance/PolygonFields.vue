<script setup lang="ts">
import { useI18n, type useAppearance } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'

/** How many sides a polygon has, or how many points a star has and how deep they are. */
const { appearance } = defineProps<{ appearance: ReturnType<typeof useAppearance> }>()
const { panels } = useI18n()
</script>

<template>
  <PanelGrid class="mt-1.5" :columns="2">
    <PanelFieldGroup :label="panels.pointCount">
      <NumberField
        data-property="point-count"
        :aria-label="panels.pointCount"
        :model-value="appearance.pointCountValue.value"
        :min="3"
        :max="60"
        :step="1"
        :sensitivity="0.2"
        @update:model-value="appearance.updatePointCount"
        @commit="appearance.commitPointCount"
      >
        <template #icon><icon-hugeicons-pentagon class="size-3" /></template>
      </NumberField>
    </PanelFieldGroup>
    <PanelFieldGroup v-if="appearance.hasStarRatio.value" :label="panels.starRatio">
      <NumberField
        data-property="star-ratio"
        suffix="%"
        :aria-label="panels.starRatio"
        :model-value="appearance.starRatioPercent.value"
        :min="1"
        :max="100"
        @update:model-value="appearance.updateStarRatio"
        @commit="appearance.commitStarRatio"
      >
        <template #icon><icon-hugeicons-star class="size-3" /></template>
      </NumberField>
    </PanelFieldGroup>
  </PanelGrid>
</template>
