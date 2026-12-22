<script setup lang="ts">
import { useI18n, type useAppearance } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import LayerNumberField from '@/components/properties/fields/LayerNumberField.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'

/** The radius of the selection's corners, as one number or one by one, and their smoothing. */
const { appearance } = defineProps<{ appearance: ReturnType<typeof useAppearance> }>()
const { panels } = useI18n()

const CORNERS = [
  { path: 'topLeftRadius', label: 'TL' },
  { path: 'topRightRadius', label: 'TR' },
  { path: 'bottomLeftRadius', label: 'BL' },
  { path: 'bottomRightRadius', label: 'BR' }
] as const
</script>

<template>
  <PanelGrid v-if="!appearance.showIndependentCorners.value" class="mt-1.5" :columns="2">
    <PanelFieldGroup :label="panels.radius">
      <LayerNumberField
        path="cornerRadius"
        :paths="appearance.cornerRadiusBindingPaths.value"
        :node-id="appearance.isMulti.value ? undefined : appearance.node.value?.id"
        :label="panels.radius"
        :model-value="appearance.cornerRadiusValue.value"
        :min="0"
        @update:model-value="appearance.updateUniformRadius"
        @commit="appearance.commitUniformRadius"
      >
        <template #icon><icon-hugeicons-square-round-corner class="size-3" /></template>
      </LayerNumberField>
    </PanelFieldGroup>
    <div class="flex h-6 items-center justify-end">
      <IconButton
        size="xs"
        :label="panels.independentCornerRadii"
        @click="appearance.toggleIndependentCorners"
      >
        <icon-hugeicons-square-round-corner class="size-3" />
      </IconButton>
    </div>
  </PanelGrid>
  <PanelGrid
    v-else-if="appearance.node.value"
    class="mt-1.5 [&>[data-slot=actions]]:self-start"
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
    <template #actions>
      <IconButton
        active
        size="xs"
        :label="panels.independentCornerRadii"
        @click="appearance.toggleIndependentCorners"
      >
        <icon-hugeicons-square-round-corner class="size-3" />
      </IconButton>
    </template>
  </PanelGrid>

  <PanelGrid class="mt-1.5" :columns="2">
    <PanelFieldGroup :label="panels.cornerSmoothing">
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
    </PanelFieldGroup>
  </PanelGrid>
</template>
