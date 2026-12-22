<script setup lang="ts">
import { computed } from 'vue'

import type { BlendMode } from '@kalka/scene-graph'
import { MIXED, useAppearance, useI18n } from '@kalka/vue'

import { useBlendModeOptions } from '@/components/properties/blend-mode/use'
import LayerNumberField from '@/components/properties/fields/LayerNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import CornerFields from './appearance/CornerFields.vue'
import PolygonFields from './appearance/PolygonFields.vue'
import PropertyBindButton from './component-properties/PropertyBindButton.vue'
import PropertyBoundField from './component-properties/PropertyBoundField.vue'
import VariableModeMenu from './variable-mode/VariableModeMenu.vue'
import VariableModeRows from './variable-mode/VariableModeRows.vue'

const { panels } = useI18n()
const appearance = useAppearance()
const {
  active,
  blendModeValue,
  hasCornerRadius,
  hasPointCount,
  isMulti,
  node,
  opacityPercent,
  visibilityState
} = appearance

const modes = useBlendModeOptions({ passThrough: true })
/** Layers with different modes add a row that says so; it stands for no mode of its own. */
const mixedModes = computed(() => blendModeValue.value === MIXED)
const modeOptions = computed(() => [
  ...(mixedModes.value ? [{ value: 'MIXED' as const, label: panels.value.mixed }] : []),
  ...modes.value
])
const mode = computed(() => (blendModeValue.value === MIXED ? 'MIXED' : blendModeValue.value))

function chooseMode(chosen: BlendMode | 'MIXED') {
  if (chosen !== 'MIXED') appearance.setBlendMode(chosen)
}

function previewMode(hovered: BlendMode | 'MIXED' | null) {
  appearance.previewBlendMode(hovered === 'MIXED' ? null : hovered)
}
</script>

<template>
  <PanelSection v-if="active" :label="panels.appearance">
    <template #actions>
      <VariableModeMenu />
      <PropertyBindButton field="VISIBLE" />
      <IconButton
        :label="panels.toggleVisibility"
        :active="visibilityState === 'hidden'"
        @click="appearance.toggleVisibility"
      >
        <icon-hugeicons-eye-off v-if="visibilityState === 'hidden'" class="size-3.5" />
        <icon-hugeicons-eye
          v-else
          :class="['size-3.5', visibilityState === 'mixed' && 'opacity-50']"
        />
      </IconButton>
    </template>
    <PropertyBoundField field="VISIBLE" />
    <VariableModeRows />

    <PanelGrid :columns="2">
      <PanelFieldGroup :label="panels.blendMode">
        <AppSelect
          class="w-full"
          :label="panels.blendMode"
          :options="modeOptions"
          :model-value="mode"
          :preview="previewMode"
          @update:model-value="chooseMode"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.opacity">
        <LayerNumberField
          path="opacity"
          suffix="%"
          :node-id="isMulti ? undefined : node?.id"
          :label="panels.opacity"
          :model-value="opacityPercent"
          :min="0"
          :max="100"
          @update:model-value="appearance.updateProp('opacity', $event / 100)"
          @commit="
            (percent, before) => appearance.commitProp('opacity', percent / 100, before / 100)
          "
        >
          <template #icon><icon-hugeicons-blend class="size-3" /></template>
        </LayerNumberField>
      </PanelFieldGroup>
    </PanelGrid>

    <CornerFields v-if="hasCornerRadius" :appearance="appearance" />
    <PolygonFields v-if="hasPointCount" :appearance="appearance" />
  </PanelSection>
</template>
