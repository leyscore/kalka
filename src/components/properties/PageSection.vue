<script setup lang="ts">
import { computed } from 'vue'

import type { Color, Fill } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { updateCanvasBackground } from '@/app/settings/preferences/store'
import ColorPicker from '@/components/ColorPicker/ColorPicker.vue'
import PaintField from '@/components/properties/paint/PaintField.vue'
import PaintValue from '@/components/properties/paint/PaintValue.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/** The color behind the layers of the open page. */
const { panels } = useI18n()
const store = useEditorStore()

/** Choosing a color shows it: the canvas goes from Kalka's own background to the page's. */
const background = computed({
  get: () => store.state.pageColor,
  set: (color: Color) => {
    store.setPageColor(color)
    updateCanvasBackground('document')
  }
})
/** The swatch shows how transparent the color is by itself, so the fill stays opaque. */
const swatch = computed((): Fill => ({
  type: 'SOLID',
  color: background.value,
  opacity: 1,
  visible: true
}))
</script>

<template>
  <PanelSection :label="panels.page">
    <PaintField
      :opacity="background.a"
      :opacity-label="panels.opacity"
      @update:opacity="(a) => (background = { ...background, a })"
    >
      <template #preview>
        <ColorPicker :color="background" @update="background = $event">
          <template #trigger>
            <button
              type="button"
              class="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
              :aria-label="panels.pageBackground"
            >
              <FillSwatch class="size-full" :fill="swatch" />
            </button>
          </template>
        </ColorPicker>
      </template>
      <template #value>
        <PaintValue
          :color="background"
          :label="panels.pageBackground"
          @update="background = $event"
        />
      </template>
    </PaintField>
  </PanelSection>
</template>
