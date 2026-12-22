<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from 'vue'

import { useViewportKind } from '@kalka/vue'

import { useMorningAgents } from '@/app/automatic-agents/morning'
import { useAutoCheckpoints } from '@/app/document/versions/checkpoints/use'
import { provideTabEditorStore } from '@/app/editor/active-store'
import { appRuntimeConfig } from '@/app/runtime/config'
import { latch } from '@/app/shell/latch'
import { useLeftPanel, type RailPanel } from '@/app/shell/left-panel/use'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { leftIslandOpen } from '@/app/shell/workspace/islands'
import { islandsOn } from '@/app/shell/workspace/layout'
import type { Tab } from '@/app/tabs'
import ActiveRoomOverlay from '@/components/collab-room/ActiveRoomOverlay.vue'
import { useRoomActions } from '@/components/collab-room/useRoomActions'
import DockedWorkspace from '@/components/editor/DockedWorkspace.vue'
import IslandsWorkspace from '@/components/editor/IslandsWorkspace.vue'
import PreviewPill from '@/components/editor/PreviewPill.vue'
import { useSteadyCanvas } from '@/components/editor/useSteadyCanvas'
import WorkspacePill from '@/components/editor/WorkspacePill.vue'
import EditorCanvas from '@/components/EditorCanvas.vue'
import MobileDrawer from '@/components/MobileDrawer.vue'
import MobileHud from '@/components/MobileHud/MobileHud.vue'
import Toolbar from '@/components/Toolbar/Toolbar.vue'

/**
 * A document tab's editor. The workspace view makes one per tab, so the tab and its store are
 * fixed for its lifetime: its UI stays bound to that document rather than following the active
 * tab to the next one when this one closes.
 */
const { tab } = defineProps<{ tab: Tab }>()
const store = tab.store
provideTabEditorStore(store)
// While this tab shows its document, a version of it is kept now and then as it is edited.
useAutoCheckpoints(store)
useMorningAgents(store)

const { isMobile } = useViewportKind()
/** Until a room's document arrives there is nothing to edit, so its screen comes alone. */
const { pending: roomPending } = useRoomActions()
/** One canvas previewing takes the whole window; in split view the panels stay. */
const playingAlone = computed(() => store.state.play !== null && store.visiblePaneCount.value <= 1)
useSteadyCanvas(store, playingAlone)

const layout = computed(() => {
  if (roomPending.value) return 'room'
  // Embedded without its interface, the editor is a bare canvas.
  if (!appRuntimeConfig.showChrome) return 'canvas'
  if (isMobile.value) return store.state.showUI ? 'mobile' : 'canvas'
  if (playingAlone.value) return 'preview'
  if (!store.state.showUI) return 'collapsed'
  return islandsOn.value ? 'islands' : 'docked'
})

// The agent, the code and the design check are asked for from outside the rail too: over the
// full-screen canvas the left panel opens as a card to show them.
const CALLED: ReadonlySet<RailPanel> = new Set(['ai', 'code', 'lint'])
const { activePanel } = useLeftPanel()
watch(activePanel, (panel) => {
  if (islandsOn.value && CALLED.has(panel)) leftIslandOpen.value = true
})

// Outside the desktop layouts, variables open as a dialog, whose code loads the first time.
const VariablesDialog = defineAsyncComponent(
  () => import('@/components/variables/VariablesDialog.vue')
)
const variablesUsed = latch(() => store.state.variablesOpen)
const variablesInDialog = computed(() => !['docked', 'islands', 'room'].includes(layout.value))
</script>

<template>
  <IslandsWorkspace v-if="layout === 'islands'" />
  <DockedWorkspace v-else-if="layout === 'docked'" />
  <div v-else class="relative flex flex-1 overflow-hidden">
    <EditorCanvas v-if="layout !== 'room'" />
    <ActiveRoomOverlay />
    <template v-if="layout === 'mobile'">
      <MobileHud />
      <Toolbar />
      <MobileDrawer />
    </template>
    <PreviewPill v-else-if="layout === 'preview'" />
    <WorkspacePill
      v-else-if="layout === 'collapsed'"
      mode="collapsed"
      :document-name="store.state.documentName"
      :shortcut="appMenuShortcutLabel('toggle-ui') ?? ''"
      @show-ui="store.state.showUI = true"
    />
  </div>

  <VariablesDialog v-if="variablesUsed && variablesInDialog" />
</template>
