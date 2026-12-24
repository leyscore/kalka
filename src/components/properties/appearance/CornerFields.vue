<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useI18n, type useAppearance } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'

/**
 * What the radius's button opens under it: the corners one by one, and their smoothing. A layer
 * whose corners are smoothed shows that without being asked.
 */
const { appearance } = defineProps<{
  appearance: ReturnType<typeof useAppearance>
}>()
const { panels } = useI18n()

const CORNERS = [
  { path: 'topLeftRadius', label: 'TL' },
  { path: 'topRightRadius', label: 'TR' },
  { path: 'bottomLeftRadius', label: 'BL' },
  { path: 'bottomRightRadius', label: 'BR' }
] as const

const selection = computed(() => appearance.nodes.value.map(({ id }) => id).join(','))
const smooths = computed(
  () =>
    appearance.showIndependentCorners.value ||
    appearance.independentCorners.value !== false ||
    appearance.cornerSmoothingPercent.value !== 0
)
/** Stays while the same layers are selected, so a drag down to zero does not take the field away. */
const smoothing = ref(smooths.value)
watch([selection, smooths], ([layers, now], [before]) => {
  smoothing.value = now || (layers === before && smoothing.value)
})
</script>

<template>
  <PanelGrid
    v-if="appearance.showIndependentCorners.value && appearance.node.value"
    class="mt-1.5"
    :columns="2"
    data-corner-grid
  >
    <VariableNumberField
      v-for="{ path, label } in CORNERS"
      :key="path"
      :label="label"
      :node-id="appearance.node.value.id"
      :binding-path="path"
      :model-value="appearance.node.value[path]"
      :min="0"
      @update:model-value="appearance.updateCornerProp(path, $event)"
      @commit="(radius, before) => appearance.commitCornerProp(path, radius, before)"
    />
  </PanelGrid>

  <PanelGrid v-if="smoothing" class="mt-1.5" :columns="2">
    <Tip :label="panels.cornerSmoothing">
      <NumberField
        data-property="corner-smoothing"
        suffix="%"
        :aria-label="panels.cornerSmoothing"
        :model-value="appearance.cornerSmoothingPercent.value"
        :min="0"
        :max="100"
        @update:model-value="appearance.updateCornerProp('cornerSmoothing', $event / 100)"
        @commit="
          (percent, before) =>
            appearance.commitCornerProp('cornerSmoothing', percent / 100, before / 100)
        "
      >
        <template #icon><icon-hugeicons-squircle class="size-3" /></template>
      </NumberField>
    </Tip>
  </PanelGrid>
</template>
