<script setup lang="ts">
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { defineAsyncComponent } from 'vue'

import { useI18n } from '@kalka/vue'

import { queuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import { findState } from '@/app/editor/find/state'
import { latch } from '@/app/shell/latch'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import splitterTheme from '@/theme/splitter'

import AssetsPanel from './assets-panel/AssetsPanel.vue'
import CodePanel from './CodePanel.vue'
import CommentsPanel from './comments/CommentsPanel.vue'
import DesignCheckPanel from './design-check/DesignCheckPanel.vue'
import FindPanel from './find/FindPanel.vue'
import FolderPanel from './folder/FolderPanel.vue'
import LayerTree from './LayerTree/LayerTree.vue'
import PagesPanel from './PagesPanel.vue'
import ProjectPanel from './project/ProjectPanel.vue'
import HistoryPanel from './versions/HistoryPanel.vue'

const { panels } = useI18n()
const { activePanel } = useLeftPanel()
const findOpen = findState.open
// The chat, its model SDKs and markdown load when the agent first opens, then stay mounted.
const ChatPanel = defineAsyncComponent(() => import('./ChatPanel.vue'))
// A request sent from the canvas, such as the field under the selection, mounts it out of sight.
const chatUsed = latch(() => activePanel.value === 'ai' || queuedChatPrompt().value !== null)
const splitterStyles = tv(splitterTheme)({ direction: 'vertical' })
</script>

<template>
  <aside
    data-test-id="layers-panel"
    class="flex min-w-0 flex-1 overflow-hidden"
    style="contain: paint layout style"
  >
    <div class="flex min-w-0 flex-1 flex-col overflow-hidden">
      <AssetsPanel
        v-if="activePanel === 'assets'"
        class="motion-safe:animate-in fade-in-0 duration-150"
      />
      <FolderPanel
        v-else-if="activePanel === 'folder'"
        class="motion-safe:animate-in fade-in-0 duration-150"
      />
      <HistoryPanel
        v-else-if="activePanel === 'history'"
        class="motion-safe:animate-in fade-in-0 duration-150"
      />
      <ProjectPanel
        v-else-if="activePanel === 'instructions'"
        class="motion-safe:animate-in fade-in-0 duration-150"
      />
      <CommentsPanel
        v-else-if="activePanel === 'comments'"
        class="motion-safe:animate-in fade-in-0 duration-150"
      />
      <!-- Figma's ⌘F takes the place of the pages and layers until it is closed. -->
      <FindPanel
        v-else-if="activePanel === 'file' && findOpen"
        class="motion-safe:animate-in fade-in-0 duration-150"
      />
      <SplitterGroup
        v-else-if="activePanel === 'file'"
        direction="vertical"
        auto-save-id="layers-layout"
        class="flex-1 overflow-hidden motion-safe:animate-in fade-in-0 duration-150"
      >
        <SplitterPanel
          :default-size="22"
          :min-size="10"
          :max-size="60"
          class="flex flex-col overflow-hidden"
        >
          <PagesPanel />
        </SplitterPanel>
        <SplitterResizeHandle :class="splitterStyles.handle()">
          <div :class="splitterStyles.divider({ class: 'inset-x-3 bg-hairline' })" />
        </SplitterResizeHandle>
        <SplitterPanel :default-size="78" :min-size="20" class="flex flex-col overflow-hidden">
          <header
            data-test-id="layers-header"
            class="shrink-0 px-4 pt-3 pb-1.5 text-[11px] font-semibold text-muted"
          >
            {{ panels.layers }}
          </header>
          <LayerTree data-test-id="layers-tree" />
        </SplitterPanel>
      </SplitterGroup>
      <!-- Mounted from the start, as when they were tabs: the code view keeps its scroll and the check its list. -->
      <!-- Shown again, a panel fades in: the animation restarts each time it leaves display: none. -->
      <div
        v-show="activePanel === 'code'"
        class="flex min-h-0 flex-1 flex-col motion-safe:animate-in fade-in-0 duration-150"
      >
        <CodePanel :active="activePanel === 'code'" />
      </div>
      <div
        v-show="activePanel === 'lint'"
        class="flex min-h-0 flex-1 flex-col motion-safe:animate-in fade-in-0 duration-150"
      >
        <DesignCheckPanel :active="activePanel === 'lint'" />
      </div>
      <section
        v-if="chatUsed"
        v-show="activePanel === 'ai'"
        role="tabpanel"
        :aria-label="panels.ai"
        data-test-id="agent-panel"
        class="flex min-h-0 flex-1 flex-col motion-safe:animate-in fade-in-0 duration-150"
      >
        <ChatPanel />
      </section>
    </div>
  </aside>
</template>
