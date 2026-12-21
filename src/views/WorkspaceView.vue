<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { useEventListener } from '@vueuse/core'
import { computed, defineAsyncComponent, onMounted, onUnmounted, provide } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useCollaborationMessages } from '@kalka/vue'

import { exposeAutomationTestRequests } from '@/app/automation/bridge/test-hooks'
import { scheduleMCPRuntime, stopMCPRuntime } from '@/app/automation/mcp/runtime'
import { startWebMCP } from '@/app/automation/webmcp/runtime'
import { exposeCollaborationActions } from '@/app/browser-bridge'
import { useJoinRoom } from '@/app/collab/join'
import { COLLAB_KEY, useCollab } from '@/app/collab/use'
import { appRuntimeConfig } from '@/app/runtime/config'
import { settingsOpen } from '@/app/settings/open'
import { syncAddressWithTabs } from '@/app/shell/address/sync'
import { useDocumentDrop } from '@/app/shell/document-drop'
import { useDocumentHandoff } from '@/app/shell/document-handoff'
import { useKeyboard } from '@/app/shell/keyboard/use'
import { useSystemFiles } from '@/app/shell/launch/files'
import { openDesign, openFirstTab } from '@/app/shell/launch/first-tab'
import { useLaunchLinks } from '@/app/shell/launch/links'
import { linkedServer, readLaunchRequest } from '@/app/shell/launch/request'
import { useEditorMenu } from '@/app/shell/menu/use'
import { toast } from '@/app/shell/ui'
import { activeTab, getActiveStore } from '@/app/tabs'
import { tabsInTopBar } from '@/app/tabs/placement'
import AboutDialog from '@/components/about/AboutDialog.vue'
import DataFillDialog from '@/components/canvas/DataFillDialog.vue'
import CommandPalette from '@/components/commands/CommandPalette.vue'
import FrameAutomationsDialog from '@/components/handoff/FrameAutomationsDialog.vue'
import HomeWorkspace from '@/components/home/HomeWorkspace.vue'
import KeyboardShortcutsDialog from '@/components/keyboard-shortcuts/KeyboardShortcutsDialog.vue'
import FlowMapDialog from '@/components/prototype/FlowMapDialog.vue'
import RenameSelectionDialog from '@/components/selection/RenameSelectionDialog.vue'
import AccountSwitchDialog from '@/components/shell/AccountSwitchDialog.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
import TabBar from '@/components/TabBar.vue'
import TextLinkDialog from '@/components/text/TextLinkDialog.vue'
import OffsetPathDialog from '@/components/vector/OffsetPathDialog.vue'
import SimplifyVectorDialog from '@/components/vector/SimplifyVectorDialog.vue'
import { IS_TAURI } from '@/constants'

// The editor's code loads apart from the home screen's, so the home screen shows sooner.
const EditorWorkspace = defineAsyncComponent(
  () => import('@/components/editor/EditorWorkspace.vue')
)
const EditorTour = defineAsyncComponent(() => import('@/components/onboarding/EditorTour.vue'))

const route = useRoute()
const router = useRouter()
const messages = useCollaborationMessages()
const joinRoom = useJoinRoom()

const request = readLaunchRequest(route)
const startedBlank = openFirstTab(request, joinRoom)
const openSystemFiles = useSystemFiles()
const followLinks = useLaunchLinks({
  router,
  route,
  joinRoom,
  startedBlank,
  fromCloud: request.cloud
})

/** The tab whose document is on screen; Home has none. */
const documentTab = computed(() => (activeTab.value?.kind === 'home' ? undefined : activeTab.value))
// In the desktop editor the top bar is the window's title bar; the banners come under it there.
const bannersOnTop = computed(() => !(IS_TAURI && tabsInTopBar.value))
// A canvas shown bare, as an embed or a capture, has no bar at all.
const showTabBar = computed(() => !tabsInTopBar.value && appRuntimeConfig.showChrome)

useHead({ title: request.demo ? 'Demo' : undefined })
useKeyboard()
useEditorMenu()
useDocumentDrop()
useDocumentHandoff()

const collab = useCollab()
provide(COLLAB_KEY, collab)
exposeCollaborationActions(collab, joinRoom)
exposeAutomationTestRequests()

// The browser would zoom the whole page, panels included.
useEventListener(
  document,
  'wheel',
  (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) event.preventDefault()
  },
  { passive: false }
)

const stopAddressSync = syncAddressWithTabs(router, {
  openDesign: (id, slug) => openDesign({ id, slug, node: null, server: linkedServer(route.query) }),
  openShare: joinRoom,
  notifyUnavailable: () => toast.error(messages.value.serverMissingTitle)
})

let stopWebMCP: (() => void) | undefined
onMounted(async () => {
  stopWebMCP = startWebMCP(getActiveStore)
  // The server only answers agents: it starts once the first screen is up, never before files open.
  scheduleMCPRuntime(getActiveStore)
  // Agents elsewhere reach this app through the Kalka server once remote agents are on.
  void import('@/app/automation/remote/service').then((remote) => remote.startRemoteAgents())

  await openSystemFiles()
  await followLinks()
})
onUnmounted(() => {
  stopAddressSync()
  stopWebMCP?.()
  void stopMCPRuntime()
})
</script>

<template>
  <div data-test-id="editor-root" class="flex h-screen w-screen flex-col">
    <AppBanners v-if="bannersOnTop" />
    <TabBar v-if="showTabBar" />
    <HomeWorkspace v-show="activeTab?.kind === 'home'" />
    <template v-if="documentTab">
      <EditorWorkspace :key="documentTab.id" :tab="documentTab" />
      <!-- Settings cover the editor, so the tour waits behind them and picks up where it was. -->
      <EditorTour v-if="!settingsOpen" />
    </template>

    <CommandPalette />
    <KeyboardShortcutsDialog />
    <AboutDialog v-if="!IS_TAURI" />
    <AccountSwitchDialog />
    <RenameSelectionDialog />
    <OffsetPathDialog />
    <SimplifyVectorDialog />
    <TextLinkDialog />
    <DataFillDialog />
    <FrameAutomationsDialog />
    <FlowMapDialog />
  </div>
</template>
