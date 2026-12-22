<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import FontPicker from '@/components/font-picker/FontPicker.vue'
import FontSettingsPopover from '@/components/font-settings/FontSettingsPopover.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import LetterSpacingField from './LetterSpacingField.vue'
import LineHeightField from './LineHeightField.vue'

/** A text's font and spacing: what a shared text style sets in one go. */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
const { panels } = useI18n()

const warning = computed(() => {
  const missing = text.missingFonts.value
  return `Missing font${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`
})
</script>

<template>
  <div class="mb-1.5 flex min-w-0 items-center gap-1.5">
    <FontPicker
      class="min-w-0 flex-1"
      :label="panels.fontFamily"
      :model-value="node.fontFamily"
      :preview="text.previewFamily"
      @select="text.setFamily"
    />
    <FontSettingsPopover />
    <Tip v-if="text.hasMissingFonts.value" :label="warning">
      <icon-hugeicons-alert-02
        class="size-3.5 shrink-0 text-[var(--color-warning-action)]"
        role="img"
        :aria-label="warning"
      />
    </Tip>
  </div>

  <PanelGrid class="mb-3" :columns="2">
    <PanelFieldGroup :label="panels.fontWeight">
      <AppSelect
        :label="panels.fontWeight"
        :options="text.weights"
        :model-value="node.fontWeight"
        :preview="text.previewWeight"
        @update:model-value="text.setWeight"
      />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.fontSize">
      <VariableNumberField
        binding-path="fontSize"
        :node-id="node.id"
        :aria-label="panels.fontSize"
        :model-value="node.fontSize"
        :min="1"
        :max="1000"
        @update:model-value="text.updateProp('fontSize', $event)"
        @commit="(size, before) => text.commitProp('fontSize', size, before)"
      />
    </PanelFieldGroup>
  </PanelGrid>

  <PanelGrid class="mb-3" :columns="2">
    <PanelFieldGroup :label="panels.lineHeight">
      <LineHeightField
        :node="node"
        @update="text.updateProp('lineHeight', $event)"
        @commit="(height, before) => text.commitProp('lineHeight', height, before)"
      />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.letterSpacing">
      <LetterSpacingField
        :node="node"
        @update="text.updateProp('letterSpacing', $event)"
        @commit="(spacing, before) => text.commitProp('letterSpacing', spacing, before)"
      />
    </PanelFieldGroup>
  </PanelGrid>
</template>
