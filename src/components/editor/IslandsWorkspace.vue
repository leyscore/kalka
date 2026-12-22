<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { leftIslandOpen } from '@/app/shell/workspace/islands'
import { propertiesPinned } from '@/app/shell/workspace/layout'
import CanvasStage from '@/components/editor/CanvasStage.vue'
import EditorTopBar from '@/components/editor/EditorTopBar.vue'
import PanelRail from '@/components/editor/PanelRail.vue'
import VariablesCover from '@/components/editor/VariablesCover.vue'
import LayersPanel from '@/components/LayersPanel.vue'
import PropertiesPanel from '@/components/PropertiesPanel.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
import CheckpointPreviewBanner from '@/components/versions/CheckpointPreviewBanner.vue'
import { IS_TAURI } from '@/constants'
import {
  ISLAND_GAP,
  ISLAND_LEFT_WIDTH,
  ISLAND_RAIL_WIDTH,
  ISLAND_RIGHT_WIDTH,
  ISLAND_TOP,
  islandLayout
} from '@/theme/panel/island'

/** The canvas across the whole window, with the rest of the editor in islands over it. */
const store = useEditorStore()
const { editor } = useI18n()

/** The properties show while something is selected, or all the time once pinned. */
const propertiesShown = computed(() => propertiesPinned.value || store.state.selectedIds.size > 0)

/** The room the toolbar leaves between itself and the islands. */
const TOOLBAR_CLEARANCE = 12
const RAIL_END = ISLAND_GAP + ISLAND_RAIL_WIDTH + ISLAND_GAP

const insets = computed(() => {
  const leftCard = leftIslandOpen.value ? ISLAND_LEFT_WIDTH + ISLAND_GAP : 0
  const rightCard = propertiesShown.value ? ISLAND_RIGHT_WIDTH + ISLAND_GAP : 0
  return {
    '--island-top': `${ISLAND_TOP}px`,
    '--island-left': `${RAIL_END}px`,
    '--island-left-width': `${ISLAND_LEFT_WIDTH}px`,
    '--island-right-width': `${ISLAND_RIGHT_WIDTH}px`,
    '--toolbar-inset-top': `${ISLAND_TOP + TOOLBAR_CLEARANCE}px`,
    '--toolbar-inset-left': `${RAIL_END + leftCard + TOOLBAR_CLEARANCE}px`,
    '--toolbar-inset-right': `${ISLAND_GAP + rightCard + TOOLBAR_CLEARANCE}px`
  }
})
const styles = islandLayout()
</script>

<template>
  <div data-test-id="editor-islands" :class="styles.root()" :style="insets">
    <CanvasStage islands :inert="store.state.variablesOpen" />
    <div data-test-id="island-rail" data-canvas-obstacle :class="styles.rail()">
      <PanelRail />
    </div>
    <section
      v-if="leftIslandOpen"
      data-test-id="island-left"
      data-canvas-obstacle
      data-side="left"
      :aria-label="editor.leftPanel"
      :class="styles.card()"
    >
      <LayersPanel />
    </section>
    <section
      v-if="propertiesShown"
      data-test-id="island-properties"
      data-canvas-obstacle
      data-side="right"
      :aria-label="editor.properties"
      :class="styles.card()"
    >
      <PropertiesPanel />
    </section>
    <EditorTopBar islands />
    <div :class="styles.banners()">
      <CheckpointPreviewBanner :store="store" class="panel-float rounded-lg" />
      <AppBanners v-if="IS_TAURI" />
    </div>
    <VariablesCover class="z-40" />
  </div>
</template>
