<script setup lang="ts">
import { computed, defineAsyncComponent, type Component } from 'vue'

import { useI18n } from '@kalka/vue'

import { queuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import { findState } from '@/app/editor/find/state'
import { latch } from '@/app/shell/latch'
import { useLeftPanel, type DocumentPanel, type RailPanel } from '@/app/shell/left-panel/use'
import AssetsPanel from '@/components/assets-panel/AssetsPanel.vue'
import CodePanel from '@/components/CodePanel.vue'
import CommentsPanel from '@/components/comments/CommentsPanel.vue'
import DesignCheckPanel from '@/components/design-check/DesignCheckPanel.vue'
import FindPanel from '@/components/find/FindPanel.vue'
import FolderPanel from '@/components/folder/FolderPanel.vue'
import FilePanel from '@/components/layers/FilePanel.vue'
import ProjectPanel from '@/components/project/ProjectPanel.vue'
import HistoryPanel from '@/components/versions/HistoryPanel.vue'
import { leftPanel } from '@/theme/layers/panel'

/** What the left panel shows of the document, one at a time and started again each time. */
const DOCUMENT_PANELS: Record<DocumentPanel, Component> = {
  file: FilePanel,
  assets: AssetsPanel,
  folder: FolderPanel,
  history: HistoryPanel,
  instructions: ProjectPanel,
  comments: CommentsPanel
}
const isDocumentPanel = (panel: RailPanel): panel is DocumentPanel => panel in DOCUMENT_PANELS

// The chat, its model SDKs and markdown load when the agent first opens, then stay mounted.
const ChatPanel = defineAsyncComponent(() => import('@/components/ChatPanel.vue'))

/** Over the full-screen canvas the agent has a card of its own, so the panel leaves it out. */
const { withoutAgent = false } = defineProps<{ withoutAgent?: boolean }>()
const { panels } = useI18n()
const { activePanel } = useLeftPanel()
const { root, column, view, kept } = leftPanel()

const documentPanel = computed(() => {
  const panel = activePanel.value
  if (!isDocumentPanel(panel)) return null
  // Figma's ⌘F takes the place of the pages and layers until it is closed.
  return panel === 'file' && findState.open.value ? FindPanel : DOCUMENT_PANELS[panel]
})
// A request sent from the canvas, such as the field under the selection, mounts it out of sight.
const chatUsed = latch(
  () => !withoutAgent && (activePanel.value === 'ai' || queuedChatPrompt().value !== null)
)
</script>

<template>
  <aside data-test-id="layers-panel" :class="root()">
    <div :class="column()">
      <component :is="documentPanel" v-if="documentPanel" :class="view()" />
      <!-- Mounted from the start: the code view keeps its scroll and the check its list. -->
      <div v-show="activePanel === 'code'" :class="kept()">
        <CodePanel :active="activePanel === 'code'" />
      </div>
      <div v-show="activePanel === 'lint'" :class="kept()">
        <DesignCheckPanel :active="activePanel === 'lint'" />
      </div>
      <section
        v-if="chatUsed"
        v-show="activePanel === 'ai'"
        role="tabpanel"
        :aria-label="panels.ai"
        data-test-id="agent-panel"
        :class="kept()"
      >
        <ChatPanel />
      </section>
    </div>
  </aside>
</template>
