<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import {
  personaAvailable,
  PLAY_PERSONAS,
  presentationStart,
  type PlayPersona
} from '@kalka/core/editor'
import { flowStartingPoints } from '@kalka/scene-graph'
import { formatShortcut, usePrototypeMessages, useViewportKind } from '@kalka/vue'

import { openFolderFile } from '@/app/document/folder/view'
import { useAutoCheckpoints } from '@/app/document/versions/checkpoints/use'
import { provideTabEditorStore } from '@/app/editor/active-store'
import { presentInWindow } from '@/app/prototype/preview-window'
import { appRuntimeConfig } from '@/app/runtime/config'
import { latch } from '@/app/shell/latch'
import {
  SIDE_PANEL_MIN_WIDTH,
  loadEditorLayout,
  onPanelWidthsReset,
  saveEditorLayout,
  sidePanelSizeLimits
} from '@/app/shell/layout-storage'
import { appMenuShortcut } from '@/app/shell/menu/shortcut'
import { toast } from '@/app/shell/ui'
import type { Tab } from '@/app/tabs'
import BriefRecorder from '@/components/brief/BriefRecorder.vue'
import CanvasSplitRoot from '@/components/canvas/CanvasSplitRoot.vue'
import ActiveRoomOverlay from '@/components/collab-room/ActiveRoomOverlay.vue'
import { useRoomActions } from '@/components/collab-room/useRoomActions'
import EditorCanvas from '@/components/EditorCanvas.vue'
import FolderFileView from '@/components/folder/FolderFileView.vue'
import FontStatusBanner from '@/components/font-status/FontStatusBanner.vue'
import LayersPanel from '@/components/LayersPanel.vue'
import LibraryUpdatesNotice from '@/components/libraries/LibraryUpdatesNotice.vue'
import MobileDrawer from '@/components/MobileDrawer.vue'
import MobileHud from '@/components/MobileHud/MobileHud.vue'
import PropertiesPanel from '@/components/PropertiesPanel.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
import Toolbar from '@/components/Toolbar/Toolbar.vue'
import CheckpointPreviewBanner from '@/components/versions/CheckpointPreviewBanner.vue'
import { IS_TAURI } from '@/constants'
import splitterTheme from '@/theme/splitter'

import EditorTopBar from './EditorTopBar.vue'
import PanelRail from './PanelRail.vue'
import { useSteadyCanvas } from './useSteadyCanvas'
import WorkspacePill from './WorkspacePill.vue'

const showChrome = appRuntimeConfig.showChrome

// Notifications stack in the canvas corner, above the font notices, while this document is open.
const notificationStack = useTemplateRef<HTMLElement>('notificationStack')
onMounted(() => {
  toast.host.value = notificationStack.value
})
onBeforeUnmount(() => {
  if (toast.host.value === notificationStack.value) toast.host.value = null
})
/**
 * The document tab this workspace edits. WorkspaceView keys the workspace by tab, so the tab and
 * its store are fixed for its lifetime, and its editor UI stays bound to that document rather
 * than following the active tab to the next document when this one closes.
 */
const { tab } = defineProps<{ tab: Tab }>()
const store = tab.store
provideTabEditorStore(store)
// While this tab shows its document, a version of it is kept now and then as it is edited.
useAutoCheckpoints(store)
// Variables and their code views load the first time they open: as a page over the panels and the
// canvas in the desktop layout, as a dialog in the others.
const VariablesDialog = defineAsyncComponent(
  () => import('@/components/variables/VariablesDialog.vue')
)
const VariablesPage = defineAsyncComponent(() => import('@/components/variables/VariablesPage.vue'))
const variablesUsed = latch(() => store.state.variablesOpen)
const { isMobile } = useViewportKind()
const initialEditorLayout = loadEditorLayout()
// Side panels keep a usable width in pixels however narrow the window, while still scaling with it.
const panels = useTemplateRef<{ $el: HTMLElement }>('panels')
const { width: panelsWidth } = useElementSize(computed(() => panels.value?.$el ?? null))
const layersLimits = computed(() =>
  sidePanelSizeLimits(SIDE_PANEL_MIN_WIDTH.layers, panelsWidth.value)
)
const propertiesLimits = computed(() =>
  sidePanelSizeLimits(SIDE_PANEL_MIN_WIDTH.properties, panelsWidth.value)
)
// View › Reset panel widths puts both side panels back; the canvas takes the rest.
const layersPanel = useTemplateRef<{ resize: (size: number) => void }>('layersPanel')
const propertiesPanel = useTemplateRef<{ resize: (size: number) => void }>('propertiesPanel')
onPanelWidthsReset(([layers, , properties]) => {
  layersPanel.value?.resize(layers)
  propertiesPanel.value?.resize(properties)
})
const horizontalSplitterStyles = tv(splitterTheme)({ direction: 'horizontal', gutter: true })
/** One canvas previewing takes the whole window, in the canvas-only layout; split view keeps panels. */
const playingAlone = computed(() => store.state.play !== null && store.visiblePaneCount.value <= 1)
useSteadyCanvas(store, playingAlone)
/** The flows of the page presented, to pick another one from the preview pill. */
const presentedFlows = computed(() => {
  void store.state.sceneVersion
  if (!store.state.play?.present) return []
  return flowStartingPoints(store.graph, store.state.currentPageId).map(
    ({ node, startingPoint }) => ({ value: node.id, label: startingPoint.name || node.name })
  )
})
const prototypeMessages = usePrototypeMessages()
const PERSONA_LABELS = {
  default: 'personaDefault',
  new: 'personaNew',
  loaded: 'personaLoaded',
  dark: 'personaDark',
  mobile: 'personaMobile'
} as const satisfies Record<PlayPersona, string>
/**
 * Who a previewed page can be seen as, once it has a screen to present: picking someone presents
 * it. Dark mode needs a dark mode in the document.
 */
const presentedPersonas = computed(() => {
  void store.state.sceneVersion
  const play = store.state.play
  if (!play) return []
  const pageId = store.state.currentPageId
  if (!play.present && !presentationStart(store.graph, pageId, store.state.selectedIds)) return []
  const m = prototypeMessages.value
  return PLAY_PERSONAS.map((persona) => {
    const available = personaAvailable(store.graph, persona)
    return {
      value: persona,
      label: available ? m[PERSONA_LABELS[persona]] : m.personaDarkUnavailable,
      disabled: !available
    }
  })
})

function isPersona(value: string): value is PlayPersona {
  return PLAY_PERSONAS.some((persona) => persona === value)
}

// Until a room's document arrives there is nothing to edit, so its screen replaces the editor.
const { pending: roomPending } = useRoomActions()
const desktopLayout = computed(
  () => !isMobile.value && showChrome && store.state.showUI && !playingAlone.value
)
</script>

<template>
  <div v-if="roomPending" :key="'room-' + tab.id" class="relative flex flex-1 overflow-hidden">
    <ActiveRoomOverlay />
  </div>

  <div
    v-else-if="desktopLayout"
    :key="tab.id"
    class="flex flex-1 flex-col gap-2 overflow-hidden px-2 pb-2 [--color-glass-border:transparent] [--color-glass:var(--color-panel)]"
  >
    <EditorTopBar />
    <CheckpointPreviewBanner :store="store" class="panel-float rounded-lg" />
    <!-- In the desktop app the top bar is the window's title bar, so the banners come under it.
         They bring their own margins: the wrapper gives back the workspace's padding and gap. -->
    <div v-if="IS_TAURI" class="-mx-2 -mt-2 flex flex-col">
      <AppBanners />
    </div>
    <div class="flex min-h-0 flex-1 gap-2">
      <PanelRail />
      <div class="relative flex min-w-0 flex-1">
        <!-- Under the variables page the panels and canvas keep their state, out of reach. -->
        <SplitterGroup
          ref="panels"
          direction="horizontal"
          class="min-w-0 flex-1 overflow-hidden"
          :inert="store.state.variablesOpen"
          @layout="saveEditorLayout"
        >
          <SplitterPanel
            id="layers"
            ref="layersPanel"
            :default-size="initialEditorLayout[0]"
            :min-size="layersLimits.minSize"
            :max-size="layersLimits.maxSize"
            class="flex panel-float overflow-hidden"
          >
            <LayersPanel />
          </SplitterPanel>
          <SplitterResizeHandle
            data-test-id="left-splitter-handle"
            :class="horizontalSplitterStyles.handle()"
          >
            <div :class="horizontalSplitterStyles.divider()" />
          </SplitterResizeHandle>
          <SplitterPanel
            id="canvas"
            :default-size="initialEditorLayout[1]"
            :min-size="30"
            class="flex overflow-hidden rounded-xl"
          >
            <!-- A container, so the toolbar can shorten its agent field when the canvas is narrow. -->
            <div class="@container/canvas relative flex min-w-0 flex-1">
              <CanvasSplitRoot />
              <ActiveRoomOverlay />
              <!-- A file of the folder takes the canvas's place, tools included, until it is closed. -->
              <FolderFileView />
              <Toolbar v-if="!openFolderFile" />
              <BriefRecorder v-if="!openFolderFile" />
              <!-- Every notification arrives at the top centre of the canvas, where nothing else sits,
                   in one column over the font notices; once read it waits in the top bar's bell. -->
              <div
                class="pointer-events-none absolute inset-x-3 top-3 z-30 flex justify-center"
                data-slot="canvas-notices"
              >
                <div class="pointer-events-auto flex w-80 max-w-full flex-col items-center gap-2">
                  <div ref="notificationStack" class="contents" data-slot="notification-stack" />
                  <FontStatusBanner />
                </div>
              </div>
              <LibraryUpdatesNotice />
            </div>
          </SplitterPanel>
          <SplitterResizeHandle :class="horizontalSplitterStyles.handle()">
            <div :class="horizontalSplitterStyles.divider()" />
          </SplitterResizeHandle>
          <SplitterPanel
            id="properties"
            ref="propertiesPanel"
            :default-size="initialEditorLayout[2]"
            :min-size="propertiesLimits.minSize"
            :max-size="propertiesLimits.maxSize"
            class="flex flex-col panel-float overflow-hidden"
          >
            <PropertiesPanel />
          </SplitterPanel>
        </SplitterGroup>
        <VariablesPage
          v-if="variablesUsed"
          v-show="store.state.variablesOpen"
          :open="store.state.variablesOpen"
          class="absolute inset-0 z-20"
        />
      </div>
    </div>
  </div>

  <div
    v-else-if="isMobile && showChrome && store.state.showUI"
    :key="'mobile-' + tab.id"
    class="flex flex-1 overflow-hidden"
  >
    <div class="relative flex min-w-0 flex-1">
      <EditorCanvas />
      <ActiveRoomOverlay />
      <MobileHud />
      <Toolbar />
    </div>
    <MobileDrawer />
  </div>

  <div v-else-if="showChrome" :key="'collapsed-' + tab.id" class="flex flex-1 overflow-hidden">
    <div class="relative flex min-w-0 flex-1">
      <EditorCanvas />
      <ActiveRoomOverlay />
      <WorkspacePill
        v-if="!isMobile && playingAlone"
        mode="preview"
        :document-name="store.state.documentName"
        :shortcut="formatShortcut(appMenuShortcut('toggle-preview')) ?? ''"
        :flows="presentedFlows"
        :flow-id="store.state.play?.present?.startId"
        @reset="store.resetPlay()"
        @leave="store.stopPlay()"
        @flow="store.presentFrom"
        @window="presentInWindow(store)"
        :personas="presentedPersonas"
        :persona="store.state.play?.persona ?? 'default'"
        @persona="(value) => isPersona(value) && store.setPlayPersona(value)"
      />
      <WorkspacePill
        v-else-if="!isMobile"
        mode="collapsed"
        :document-name="store.state.documentName"
        :shortcut="formatShortcut(appMenuShortcut('toggle-ui')) ?? ''"
        @show-ui="store.state.showUI = true"
      />
    </div>
  </div>

  <div v-else :key="'bare-' + tab.id" class="flex flex-1 overflow-hidden">
    <div class="relative flex min-w-0 flex-1">
      <EditorCanvas />
      <ActiveRoomOverlay />
    </div>
  </div>

  <VariablesDialog v-if="variablesUsed && !desktopLayout" />
</template>
