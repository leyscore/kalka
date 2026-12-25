<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, defineAsyncComponent, ref, useTemplateRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  loadEditorLayout,
  onPanelWidthsReset,
  saveEditorLayout,
  SIDE_PANEL_MIN_WIDTH,
  sidePanelSizeLimits
} from '@/app/shell/layout-storage'
import { workspaceLayout } from '@/app/shell/workspace/layout'
import { timelineOf } from '@/app/timeline/session'
import BriefRecorder from '@/components/brief/BriefRecorder.vue'
import CanvasStage from '@/components/editor/CanvasStage.vue'
import EditorTopBar from '@/components/editor/EditorTopBar.vue'
import FloatingPanel from '@/components/editor/FloatingPanel.vue'
import PanelRail from '@/components/editor/PanelRail.vue'
import VariablesCover from '@/components/editor/VariablesCover.vue'
import LayersPanel from '@/components/LayersPanel.vue'
import PropertiesPanel from '@/components/PropertiesPanel.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
import CheckpointPreviewBanner from '@/components/versions/CheckpointPreviewBanner.vue'
import { IS_TAURI } from '@/constants'
import splitterTheme from '@/theme/splitter'
import { dockedWorkspace } from '@/theme/workspace'

/**
 * The desktop editor: the rail, then the canvas between its side panels. Each panel sits in its
 * column, floats over the canvas as a card, or is out of sight, and the canvas takes the columns
 * left empty.
 */
const store = useEditorStore()
const timeline = timelineOf(store)
const TimelinePanel = defineAsyncComponent(() => import('@/components/timeline/TimelinePanel.vue'))
const { editor } = useI18n()

const [leftSize, canvasSize, rightSize] = loadEditorLayout()
/** The side panels' widths as they stand, in percent; the theme rounds them to whole pixels. */
const leftWidth = ref(leftSize)
const rightWidth = ref(rightSize)
/** Widths are kept for the three columns together, so a layout missing a panel is not stored. */
function keepWidths(sizes: number[]) {
  if (sizes.length === 3) saveEditorLayout(sizes)
}

// Side panels keep a usable width in pixels however narrow the window, and still scale with it.
const columns = useTemplateRef<{ $el: HTMLElement }>('columns')
const { width } = useElementSize(computed(() => columns.value?.$el ?? null))
const leftLimits = computed(() => sidePanelSizeLimits(SIDE_PANEL_MIN_WIDTH.layers, width.value))
const rightLimits = computed(() =>
  sidePanelSizeLimits(SIDE_PANEL_MIN_WIDTH.properties, width.value)
)

type Column = { resize: (size: number) => void }
const left = useTemplateRef<Column>('left')
const right = useTemplateRef<Column>('right')
// Both side panels go back to their first widths, and the canvas takes the rest.
onPanelWidthsReset(([first, , last]) => {
  left.value?.resize(first)
  right.value?.resize(last)
})

const styles = dockedWorkspace()
const splitter = tv(splitterTheme)({ direction: 'horizontal' })
</script>

<template>
  <div :class="styles.root()">
    <EditorTopBar />
    <CheckpointPreviewBanner :store="store" class="panel-float rounded-lg" />
    <!-- In the desktop app the top bar is the window's title bar, so the banners come under it. -->
    <div v-if="IS_TAURI" :class="styles.banners()">
      <AppBanners />
    </div>
    <div :class="styles.body()">
      <PanelRail :class="styles.rail()" />
      <div :class="styles.area()">
        <!-- Under the variables page the panels and canvas keep their state, out of reach. -->
        <SplitterGroup
          ref="columns"
          direction="horizontal"
          :inert="store.state.variablesOpen"
          :class="styles.columns()"
          @layout="keepWidths"
        >
          <template v-if="workspaceLayout.left === 'docked'">
            <SplitterPanel
              id="layers"
              ref="left"
              :order="1"
              :default-size="leftSize"
              v-bind="leftLimits"
              :class="styles.panel()"
              :style="{ '--panel-size': leftWidth }"
              @resize="leftWidth = $event"
            >
              <LayersPanel />
            </SplitterPanel>
            <SplitterResizeHandle data-test-id="left-splitter-handle" :class="splitter.handle()">
              <div :class="splitter.divider({ class: styles.line() })" />
            </SplitterResizeHandle>
          </template>
          <SplitterPanel
            id="canvas"
            :order="2"
            :default-size="canvasSize"
            :min-size="30"
            :class="styles.canvas()"
          >
            <CanvasStage>
              <template #tools><BriefRecorder /></template>
            </CanvasStage>
            <TimelinePanel v-if="timeline.open" />
          </SplitterPanel>
          <template v-if="workspaceLayout.right === 'docked'">
            <SplitterResizeHandle :class="splitter.handle()">
              <div :class="splitter.divider({ class: styles.line() })" />
            </SplitterResizeHandle>
            <SplitterPanel
              id="properties"
              ref="right"
              :order="3"
              :default-size="rightSize"
              v-bind="rightLimits"
              :class="styles.panel({ class: 'flex-col' })"
              :style="{ '--panel-size': rightWidth }"
              @resize="rightWidth = $event"
            >
              <PropertiesPanel />
            </SplitterPanel>
          </template>
        </SplitterGroup>
        <template v-if="!store.state.variablesOpen">
          <FloatingPanel
            v-if="workspaceLayout.left === 'floating'"
            side="left"
            :heading="editor.leftPanel"
          >
            <LayersPanel />
          </FloatingPanel>
          <FloatingPanel
            v-if="workspaceLayout.right === 'floating'"
            side="right"
            :heading="editor.properties"
          >
            <PropertiesPanel />
          </FloatingPanel>
        </template>
        <VariablesCover class="z-20" />
      </div>
    </div>
  </div>
</template>
