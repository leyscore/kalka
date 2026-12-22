<script setup lang="ts">
import { computed } from 'vue'

import type { BlendMode } from '@kalka/scene-graph'
import { MIXED, useAppearance, useI18n } from '@kalka/vue'

import { useBlendModeOptions } from '@/components/properties/blend-mode/use'
import LayerNumberField from '@/components/properties/fields/LayerNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import CornerFields from './appearance/CornerFields.vue'
import PolygonFields from './appearance/PolygonFields.vue'
import RadiusField from './appearance/RadiusField.vue'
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

/** The button lights up once the layer blends in a way of its own. */
const blends = computed(() => mode.value !== 'PASS_THROUGH' && mode.value !== 'NORMAL')
const cornersOpen = computed(() => appearance.showIndependentCorners.value)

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
      <AppSelect
        :label="panels.blendMode"
        :options="modeOptions"
        :model-value="mode"
        :preview="previewMode"
        @update:model-value="chooseMode"
      >
        <template #trigger>
          <IconButton :label="panels.blendMode" :active="blends" data-property="blend-mode">
            <icon-hugeicons-droplet class="size-3.5" />
          </IconButton>
        </template>
      </AppSelect>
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
      <LayerNumberField
        path="opacity"
        suffix="%"
        :node-id="isMulti ? undefined : node?.id"
        :label="panels.opacity"
        :model-value="opacityPercent"
        :min="0"
        :max="100"
        @update:model-value="appearance.updateProp('opacity', $event / 100)"
        @commit="(percent, before) => appearance.commitProp('opacity', percent / 100, before / 100)"
      >
        <template #icon><icon-hugeicons-blend class="size-3" /></template>
      </LayerNumberField>
      <RadiusField v-if="hasCornerRadius && !cornersOpen" :appearance="appearance" />
      <template v-if="hasCornerRadius" #actions>
        <IconButton
          size="xs"
          :active="cornersOpen"
          :label="panels.independentCornerRadii"
          @click="appearance.toggleIndependentCorners"
        >
          <icon-hugeicons-square-round-corner class="size-3" />
        </IconButton>
      </template>
    </PanelGrid>

    <CornerFields v-if="hasCornerRadius" :appearance="appearance" />
    <PolygonFields v-if="hasPointCount" :appearance="appearance" />
  </PanelSection>
</template>
