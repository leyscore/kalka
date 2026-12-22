<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useSelectionState } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  findFrameResizePreset,
  FRAME_RESIZE_PRESET_CATEGORIES,
  FRAME_RESIZE_PRESETS
} from '@/app/editor/frame-presets'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppGroupedSelect from '@/components/ui/select/AppGroupedSelect.vue'

/** The screen size a frame matches, and the menu that gives it another one. */
const { panels } = useI18n()
const { selectedNode: frame } = useSelectionState()
const store = useEditorStore()

const matched = computed(() => {
  if (!frame.value) return undefined
  const { height, name, width } = frame.value
  return findFrameResizePreset(width, height, name)
})
const menu = computed(() =>
  FRAME_RESIZE_PRESET_CATEGORIES.map(({ labelKey, presets }) => ({
    label: panels.value[labelKey],
    items: presets.map(({ id, name }) => ({ value: id, label: name }))
  }))
)

function resize(presetId: string) {
  const size = FRAME_RESIZE_PRESETS.find(({ id }) => id === presetId)
  if (size && frame.value?.type === 'FRAME') store.resizeFrameToPreset(frame.value.id, size)
}
</script>

<template>
  <PanelSection :label="panels.frame">
    <AppGroupedSelect
      data-property="frame-preset"
      :aria-label="panels.framePreset"
      :display-value="matched?.name ?? panels.framePresetCustom"
      :groups="menu"
      :model-value="matched?.id ?? 'custom'"
      :ui="{ content: 'max-h-80', viewport: 'max-h-80' }"
      @update:model-value="resize"
    />
  </PanelSection>
</template>
