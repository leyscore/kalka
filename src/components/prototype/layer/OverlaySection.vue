<script setup lang="ts">
import type { SceneNode } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { overlayPositionOptions } from '@/components/prototype/options'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppCheckRow from '@/components/ui/toggle/AppCheckRow.vue'

/** How a screen opens over another one: where, what closes it, and the dim behind it. */
const { screen } = defineProps<{ screen: SceneNode }>()
const store = useEditorStore()
const m = usePrototypeMessages()

/** The dim an overlay's background starts with. */
const DIM = { r: 0, g: 0, b: 0, a: 0.25 }

type OverlaySettings = Pick<
  SceneNode,
  'overlayPositionType' | 'overlayBackground' | 'overlayBackgroundInteraction'
>
function set(changes: Partial<OverlaySettings>) {
  store.updateNodeWithUndo(screen.id, changes, 'Change overlay')
}
</script>

<template>
  <PanelSection :label="m.overlay">
    <AppSelect
      data-property="prototype-overlay-position"
      :label="m.position"
      :options="overlayPositionOptions(m)"
      :model-value="screen.overlayPositionType"
      @update:model-value="set({ overlayPositionType: $event })"
    />
    <AppCheckRow
      :label="m.closeOnClickOutside"
      :model-value="screen.overlayBackgroundInteraction === 'CLOSE_ON_CLICK_OUTSIDE'"
      @update:model-value="
        set({ overlayBackgroundInteraction: $event ? 'CLOSE_ON_CLICK_OUTSIDE' : 'NONE' })
      "
    />
    <AppCheckRow
      :label="m.addBackground"
      :model-value="screen.overlayBackground !== null"
      @update:model-value="set({ overlayBackground: $event ? { ...DIM } : null })"
    />
  </PanelSection>
</template>
