<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  useTemplateRef,
  watch
} from 'vue'

import {
  personaAvailable,
  PLAY_PERSONAS,
  presentationStart,
  type PlayPersona
} from '@kalka/core/editor'
import { flowStartingPoints } from '@kalka/scene-graph'
import { formatShortcut, useI18n, usePrototypeMessages, useViewportKind } from '@kalka/vue'

import { queuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import { openFolderFile } from '@/app/document/folder/view'
import { useAutoCheckpoints } from '@/app/document/versions/checkpoints/use'
import { provideTabEditorStore } from '@/app/editor/active-store'
import { presentInWindow } from '@/app/prototype/preview-window'
import { appRuntimeConfig } from '@/app/runtime/config'
import { aiHidden } from '@/app/settings/preferences/store'
import { latch } from '@/app/shell/latch'
import {
  SIDE_PANEL_MIN_WIDTH,
  loadEditorLayout,
  onPanelWidthsReset,
  saveEditorLayout,
  sidePanelSizeLimits
} from '@/app/shell/layout-storage'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { appMenuShortcut } from '@/app/shell/menu/shortcut'
import { toast } from '@/app/shell/ui'
import { closeLeftIsland, leftIslandOpen } from '@/app/shell/workspace/islands'
import {
  islandsOn,
  propertiesPinned,
  setPropertiesPinned,
  workspaceLayout
} from '@/app/shell/workspace/layout'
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
import AgentIsland from '@/components/presence/AgentIsland.vue'
import PropertiesPanel from '@/components/PropertiesPanel.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
import Toolbar from '@/components/Toolbar/Toolbar.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import CheckpointPreviewBanner from '@/components/versions/CheckpointPreviewBanner.vue'
import { IS_TAURI } from '@/constants'
import {
  ISLAND_CHAT_WIDTH,
  ISLAND_FOOT,
  ISLAND_GAP,
  ISLAND_LEFT_WIDTH,
  ISLAND_RAIL_WIDTH,
  ISLAND_RIGHT_WIDTH,
  ISLAND_TOP,
  islandLayout
} from '@/theme/panel/island'
import splitterTheme from '@/theme/splitter'

import EditorTopBar from './EditorTopBar.vue'
import FloatingPanel from './FloatingPanel.vue'
import PanelRail from './PanelRail.vue'
import { useSteadyCanvas } from './useSteadyCanvas'
import WorkspacePill from './WorkspacePill.vue'

const showChrome = appRuntimeConfig.showChrome

// Notifications stack in the canvas corner, above the font notices, while this document is open.
const notificationStack = useTemplateRef<HTMLElement>('notificationStack')
// The canvas's place moves between the docked layout and the islands, and the stack with it.
watch(notificationStack, (stack) => {
  if (stack) toast.host.value = stack
})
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
const splitter = useTemplateRef<{ $el: HTMLElement }>('splitter')
const { width: panelsWidth } = useElementSize(computed(() => splitter.value?.$el ?? null))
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

// Each side panel sits in its column, floats over the canvas as a card, or is out of sight; the
// canvas takes the columns of the panels not docked.
const { editor, panels } = useI18n()
const leftPlacement = computed(() => workspaceLayout.value.left)
const rightPlacement = computed(() => workspaceLayout.value.right)
/** Widths are kept for the three columns together, so a layout missing a panel is not stored. */
function saveDockedLayout(layout: number[]) {
  if (layout.length === 3) saveEditorLayout(layout)
}
const toolbarEdge = computed(() => workspaceLayout.value.toolbar)

// Over the full-screen canvas the left panel opens as a card when something asks for the agent,
// code or the design check, as the rail's own buttons open it.
const islands = computed(() => desktopLayout.value && islandsOn.value)
const islandStyles = islandLayout()
const { activePanel } = useLeftPanel()
// The chat, its model SDKs and markdown load when the agent is first asked for something.
const ChatPanel = defineAsyncComponent(() => import('@/components/ChatPanel.vue'))
const chatUsed = latch(() => activePanel.value === 'ai' || queuedChatPrompt().value !== null)
watch(activePanel, (panel) => {
  if (!islandsOn.value) return
  if (panel === 'ai' || panel === 'code' || panel === 'lint') leftIslandOpen.value = true
})
/** The properties show while something is selected, or all the time once pinned. */
const propertiesShown = computed(() => propertiesPinned.value || store.state.selectedIds.size > 0)
const TOOLBAR_CLEARANCE = 12
const islandInsets = computed(() => {
  const railEdge = 2 * ISLAND_GAP + ISLAND_RAIL_WIDTH
  const card = activePanel.value === 'ai' ? ISLAND_CHAT_WIDTH : ISLAND_LEFT_WIDTH
  const left = railEdge + (leftIslandOpen.value ? card + ISLAND_GAP : 0)
  const right = propertiesShown.value ? ISLAND_RIGHT_WIDTH + 2 * ISLAND_GAP : ISLAND_GAP
  return {
    '--island-top': `${ISLAND_TOP}px`,
    '--island-left': `${railEdge}px`,
    '--island-left-width': `${ISLAND_LEFT_WIDTH}px`,
    '--island-right-width': `${ISLAND_RIGHT_WIDTH}px`,
    '--toolbar-inset-top': `${ISLAND_TOP + TOOLBAR_CLEARANCE}px`,
    '--island-chat-width': `${ISLAND_CHAT_WIDTH}px`,
    '--island-foot': `${ISLAND_FOOT}px`,
    '--toolbar-inset-bottom': `${ISLAND_GAP}px`,
    '--toolbar-inset-left': `${left + TOOLBAR_CLEARANCE}px`,
    '--toolbar-inset-right': `${right + TOOLBAR_CLEARANCE}px`
  }
})
</script>

<template>
  <div v-if="roomPending" :key="'room-' + tab.id" class="relative flex flex-1 overflow-hidden">
    <ActiveRoomOverlay />
  </div>

  <div
    v-else-if="islands"
    :key="'islands-' + tab.id"
    data-test-id="editor-islands"
    :class="islandStyles.root()"
    :style="islandInsets"
  >
    <div class="@container/canvas relative flex min-w-0 flex-1" :inert="store.state.variablesOpen">
      <CanvasSplitRoot />
      <ActiveRoomOverlay />
      <FolderFileView />
      <Toolbar v-if="!openFolderFile" />
      <div
        class="pointer-events-none absolute inset-x-3 top-16 z-30 flex justify-center data-[toolbar-edge=top]:top-[124px]"
        data-slot="canvas-notices"
        :data-toolbar-edge="toolbarEdge"
      >
        <div class="pointer-events-auto flex w-80 max-w-full flex-col items-center gap-2">
          <div ref="notificationStack" class="contents" data-slot="notification-stack" />
          <FontStatusBanner />
        </div>
      </div>
      <LibraryUpdatesNotice />
      <BriefRecorder v-if="!openFolderFile" />
    </div>
    <div :class="islandStyles.railColumn()">
      <div data-canvas-obstacle data-test-id="island-rail" :class="islandStyles.rail()">
        <PanelRail island />
      </div>
    </div>
    <template v-if="!aiHidden">
      <div data-canvas-obstacle data-test-id="island-agents" :class="islandStyles.agents()">
        <AgentIsland />
      </div>
      <!-- Kept once used: closing the card never stops a reply, nor loses what is typed. -->
      <section
        v-if="chatUsed"
        v-show="leftIslandOpen && activePanel === 'ai'"
        data-canvas-obstacle
        data-slot="chat-card"
        data-test-id="island-chat"
        :aria-label="panels.ai"
        :class="islandStyles.chat()"
      >
        <ChatPanel floating @close="closeLeftIsland" />
      </section>
    </template>
    <section
      v-if="leftIslandOpen && activePanel !== 'ai'"
      data-canvas-obstacle
      data-side="left"
      data-test-id="island-left"
      :aria-label="editor.leftPanel"
      :class="islandStyles.card()"
    >
      <LayersPanel without-agent />
    </section>
    <section
      v-if="propertiesShown"
      data-canvas-obstacle
      data-side="right"
      data-test-id="island-properties"
      :aria-label="editor.properties"
      :class="islandStyles.card()"
    >
      <PropertiesPanel>
        <template #actions>
          <IconButton
            :label="editor.keepPropertiesOpen"
            side="bottom"
            size="sm"
            data-test-id="islands-keep-properties"
            :active="propertiesPinned"
            @click="setPropertiesPinned(!propertiesPinned)"
          >
            <icon-hugeicons-pin class="size-3.5" />
          </IconButton>
        </template>
      </PropertiesPanel>
    </section>
    <EditorTopBar islands />
    <div :class="islandStyles.banners()">
      <CheckpointPreviewBanner :store="store" class="panel-float rounded-lg" />
      <AppBanners v-if="IS_TAURI" />
    </div>
    <VariablesPage
      v-if="variablesUsed"
      v-show="store.state.variablesOpen"
      :open="store.state.variablesOpen"
      class="absolute inset-0 z-40"
    />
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
          ref="splitter"
          direction="horizontal"
          class="min-w-0 flex-1 overflow-hidden"
          :inert="store.state.variablesOpen"
          @layout="saveDockedLayout"
        >
          <SplitterPanel
            v-if="leftPlacement === 'docked'"
            id="layers"
            ref="layersPanel"
            :order="1"
            :default-size="initialEditorLayout[0]"
            :min-size="layersLimits.minSize"
            :max-size="layersLimits.maxSize"
            class="flex panel-float overflow-hidden"
          >
            <LayersPanel />
          </SplitterPanel>
          <SplitterResizeHandle
            v-if="leftPlacement === 'docked'"
            data-test-id="left-splitter-handle"
            :class="horizontalSplitterStyles.handle()"
          >
            <div :class="horizontalSplitterStyles.divider()" />
          </SplitterResizeHandle>
          <SplitterPanel
            id="canvas"
            :order="2"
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
                class="pointer-events-none absolute inset-x-3 top-3 z-30 flex justify-center data-[toolbar-edge=top]:top-[76px]"
                data-slot="canvas-notices"
                :data-toolbar-edge="toolbarEdge"
              >
                <div class="pointer-events-auto flex w-80 max-w-full flex-col items-center gap-2">
                  <div ref="notificationStack" class="contents" data-slot="notification-stack" />
                  <FontStatusBanner />
                </div>
              </div>
              <LibraryUpdatesNotice />
            </div>
          </SplitterPanel>
          <SplitterResizeHandle
            v-if="rightPlacement === 'docked'"
            :class="horizontalSplitterStyles.handle()"
          >
            <div :class="horizontalSplitterStyles.divider()" />
          </SplitterResizeHandle>
          <SplitterPanel
            v-if="rightPlacement === 'docked'"
            id="properties"
            ref="propertiesPanel"
            :order="3"
            :default-size="initialEditorLayout[2]"
            :min-size="propertiesLimits.minSize"
            :max-size="propertiesLimits.maxSize"
            class="flex flex-col panel-float overflow-hidden"
          >
            <PropertiesPanel />
          </SplitterPanel>
        </SplitterGroup>
        <FloatingPanel
          v-if="leftPlacement === 'floating' && !store.state.variablesOpen"
          side="left"
          :heading="editor.leftPanel"
        >
          <LayersPanel />
        </FloatingPanel>
        <FloatingPanel
          v-if="rightPlacement === 'floating' && !store.state.variablesOpen"
          side="right"
          :heading="editor.properties"
        >
          <PropertiesPanel />
        </FloatingPanel>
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
