<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useSelectionState } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { FRAME_SIZE_CATEGORIES, presetOfSize } from '@/app/editor/frame-presets'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppGroupedSelect from '@/components/ui/select/AppGroupedSelect.vue'

/** The screen size a frame matches, and the menu that gives it another one. */
const { panels } = useI18n()
const { selectedNode: frame } = useSelectionState()
const store = useEditorStore()

/** The value of a frame whose size is no preset's. No preset has this name. */
const CUSTOM = 'custom'
const matched = computed(() => frame.value && presetOfSize(frame.value))
const menu = computed(() =>
  FRAME_SIZE_CATEGORIES.map(({ labelKey, presets }) => ({
    label: panels.value[labelKey],
    items: presets.map(({ name }) => ({ value: name, label: name }))
  }))
)

function resize(chosen: string) {
  const size = FRAME_SIZE_CATEGORIES.flatMap(({ presets }) => presets).find(
    ({ name }) => name === chosen
  )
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
      :model-value="matched?.name ?? CUSTOM"
      :ui="{
        content: 'max-h-[min(20rem,var(--reka-popper-available-height))]',
        viewport: 'max-h-80'
      }"
      @update:model-value="resize"
    />
  </PanelSection>
</template>
