<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useSelectionState } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { FRAME_SIZE_CATEGORIES, presetOfSize } from '@/app/editor/frame-presets'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppGroupedSelect from '@/components/ui/select/AppGroupedSelect.vue'

const store = useEditorStore()
const { selectedNode } = useSelectionState()
const { panels } = useI18n()

/** The value of a frame whose size is no preset's. No preset has this name. */
const CUSTOM = 'custom'
const groups = computed(() =>
  FRAME_SIZE_CATEGORIES.map(({ labelKey, presets }) => ({
    label: panels.value[labelKey],
    items: presets.map(({ name }) => ({ value: name, label: name }))
  }))
)
const current = computed(() => selectedNode.value && presetOfSize(selectedNode.value))
const selectedName = computed({
  get: () => current.value?.name ?? CUSTOM,
  set: (chosen) => {
    const frame = selectedNode.value
    const preset = FRAME_SIZE_CATEGORIES.flatMap(({ presets }) => presets).find(
      ({ name }) => name === chosen
    )
    if (frame?.type === 'FRAME' && preset) store.resizeFrameToPreset(frame.id, preset)
  }
})
const displayValue = computed(() => current.value?.name ?? panels.value.framePresetCustom)
const selectUI = {
  content: 'max-h-80',
  viewport: 'max-h-80'
}
</script>

<template>
  <PanelSection :label="panels.frame">
    <AppGroupedSelect
      v-model="selectedName"
      data-property="frame-preset"
      :aria-label="panels.framePreset"
      :groups="groups"
      :display-value="displayValue"
      :ui="selectUI"
    />
  </PanelSection>
</template>
