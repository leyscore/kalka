<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { useEventListener } from '@vueuse/core'
import { computed, defineAsyncComponent, onMounted, onUnmounted, provide } from 'vue'
import { useRouter } from 'vue-router'

import { useI18n } from '@kalka/vue'

import { exposeAutomationTestRequests } from '@/app/automation/bridge/test-hooks'
import { scheduleMCPRuntime, stopMCPRuntime } from '@/app/automation/mcp/runtime'
import { startWebMCP } from '@/app/automation/webmcp/runtime'
import { exposeCollaborationActions } from '@/app/browser-bridge'
import { COLLAB_KEY } from '@/app/collab/context'
import { useJoinRoom } from '@/app/collab/join'
import { useCollab } from '@/app/collab/use'
import { appRuntimeConfig } from '@/app/runtime/config'
import { settingsOpen } from '@/app/settings/open'
import { syncAddressWithTabs } from '@/app/shell/address/sync'
import { useDocumentDrop } from '@/app/shell/document-drop'
import { useDocumentHandoff } from '@/app/shell/document-handoff'
import { useKeyboard } from '@/app/shell/keyboard/use'
import { openDesign, startWindow } from '@/app/shell/launch'
import { useEditorMenu } from '@/app/shell/menu/use'
import { toast } from '@/app/shell/ui'
import { activeTab, getActiveStore } from '@/app/tabs'
import { tabsInTopBar } from '@/app/tabs/placement'
import HomeWorkspace from '@/components/home/HomeWorkspace.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
import WorkspaceDialogs from '@/components/shell/WorkspaceDialogs.vue'
import TabBar from '@/components/TabBar.vue'
import { IS_TAURI } from '@/constants'

/**
 * The window: Home or the document in front, under the tab bar. How it starts, on which document
 * and from which link, is `src/app/shell/launch`.
 */

// The editor's code loads apart from the home screen's, so the home screen shows sooner.
const EditorWorkspace = defineAsyncComponent(
  () => import('@/components/editor/EditorWorkspace.vue')
)
const EditorTour = defineAsyncComponent(() => import('@/components/onboarding/EditorTour.vue'))

const router = useRouter()
const { collaboration } = useI18n()
const joinRoom = useJoinRoom()
const openDocument = computed(() => (activeTab.value?.kind === 'home' ? null : activeTab.value))

const openLaunched = startWindow(router, joinRoom)
useHead({ title: router.currentRoute.value.meta.demo ? 'Demo' : undefined })
useKeyboard()
useEditorMenu()
useDocumentDrop()
useDocumentHandoff()

const collab = useCollab()
provide(COLLAB_KEY, collab)
exposeCollaborationActions(collab, joinRoom)
exposeAutomationTestRequests()

const leaving = [
  syncAddressWithTabs(router, {
    openDesign: (id, slug) => openDesign(id, slug, router.currentRoute.value.query),
    openShare: joinRoom,
    notifyUnavailable: () => toast.error(collaboration.value.serverMissingTitle)
  })
]

/** Zooming is the canvas's own: the browser's would scale the whole interface. */
function keepPageZoom(event: WheelEvent): void {
  if (event.ctrlKey || event.metaKey) event.preventDefault()
}
useEventListener(document, 'wheel', keepPageZoom, { passive: false })

onMounted(() => {
  leaving.push(startWebMCP(getActiveStore))
  // The server only answers agents: it starts once the first screen is up, never before files open.
  scheduleMCPRuntime(getActiveStore)
  // Agents elsewhere reach this app through the Kalka server once remote agents are on.
  void import('@/app/automation/remote/service').then((remote) => remote.startRemoteAgents())
  leaving.push(openLaunched())
})

onUnmounted(() => {
  for (const leave of leaving.splice(0)) leave()
  void stopMCPRuntime()
})
</script>

<template>
  <div data-test-id="editor-root" class="flex h-screen w-screen flex-col">
    <WorkspaceDialogs />
    <!-- In the desktop editor the top bar is the window's title bar; the banners come under it there. -->
    <AppBanners v-if="!(IS_TAURI && tabsInTopBar)" />
    <!-- A canvas shown bare, as an embed or a capture, has no bar at all. -->
    <TabBar v-if="appRuntimeConfig.showChrome && !tabsInTopBar" />
    <HomeWorkspace v-show="activeTab?.kind === 'home'" />
    <template v-if="openDocument">
      <EditorWorkspace :key="openDocument.id" :tab="openDocument" />
      <!-- Settings cover the editor, so the tour waits behind them and picks up where it was. -->
      <EditorTour v-if="!settingsOpen" />
    </template>
  </div>
</template>
