<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'

import { useI18n } from '@kalka/vue'

import { queuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import { useEditorStore } from '@/app/editor/active-store'
import { aiHidden } from '@/app/settings/preferences/store'
import { latch } from '@/app/shell/latch'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { closeLeftIsland, leftIslandOpen } from '@/app/shell/workspace/islands'
import { propertiesPinned, setPropertiesPinned } from '@/app/shell/workspace/layout'
import { timelineOf } from '@/app/timeline/session'
import BriefRecorder from '@/components/brief/BriefRecorder.vue'
import CanvasStage from '@/components/editor/CanvasStage.vue'
import EditorTopBar from '@/components/editor/EditorTopBar.vue'
import PanelRail from '@/components/editor/PanelRail.vue'
import VariablesCover from '@/components/editor/VariablesCover.vue'
import LayersPanel from '@/components/LayersPanel.vue'
import AgentIsland from '@/components/presence/AgentIsland.vue'
import PropertiesPanel from '@/components/PropertiesPanel.vue'
import AppBanners from '@/components/shell/AppBanners.vue'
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

/** The canvas across the whole window, with the rest of the editor in islands over it. */
const store = useEditorStore()
const timeline = timelineOf(store)
const TimelinePanel = defineAsyncComponent(() => import('@/components/timeline/TimelinePanel.vue'))
const { editor, panels } = useI18n()
const { activePanel } = useLeftPanel()

// The chat, its model SDKs and markdown load when the agent is first asked for something.
const ChatPanel = defineAsyncComponent(() => import('@/components/ChatPanel.vue'))
const chatShown = computed(() => activePanel.value === 'ai')
const chatUsed = latch(() => chatShown.value || queuedChatPrompt().value !== null)

/** The properties show while something is selected, or all the time once pinned. */
const propertiesShown = computed(() => propertiesPinned.value || store.state.selectedIds.size > 0)

/** The room the toolbar leaves between itself and the islands. */
const TOOLBAR_CLEARANCE = 12
const RAIL_END = ISLAND_GAP + ISLAND_RAIL_WIDTH + ISLAND_GAP

const insets = computed(() => {
  const leftWidth = chatShown.value ? ISLAND_CHAT_WIDTH : ISLAND_LEFT_WIDTH
  const leftCard = leftIslandOpen.value ? leftWidth + ISLAND_GAP : 0
  const rightCard = propertiesShown.value ? ISLAND_RIGHT_WIDTH + ISLAND_GAP : 0
  return {
    '--island-top': `${ISLAND_TOP}px`,
    '--island-left': `${RAIL_END}px`,
    '--island-left-width': `${ISLAND_LEFT_WIDTH}px`,
    '--island-right-width': `${ISLAND_RIGHT_WIDTH}px`,
    '--island-chat-width': `${ISLAND_CHAT_WIDTH}px`,
    '--island-foot': `${ISLAND_FOOT}px`,
    '--toolbar-inset-top': `${ISLAND_TOP + TOOLBAR_CLEARANCE}px`,
    '--toolbar-inset-bottom': `${ISLAND_GAP}px`,
    '--toolbar-inset-left': `${RAIL_END + leftCard + TOOLBAR_CLEARANCE}px`,
    '--toolbar-inset-right': `${ISLAND_GAP + rightCard + TOOLBAR_CLEARANCE}px`
  }
})
const styles = islandLayout()
</script>

<template>
  <div data-test-id="editor-islands" :class="styles.root()" :style="insets">
    <CanvasStage islands :inert="store.state.variablesOpen">
      <template #tools>
        <BriefRecorder />
      </template>
    </CanvasStage>
    <div :class="styles.railColumn()">
      <div data-test-id="island-rail" data-canvas-obstacle :class="styles.rail()">
        <PanelRail island />
      </div>
    </div>
    <template v-if="!aiHidden">
      <div data-test-id="island-agents" data-canvas-obstacle :class="styles.agents()">
        <AgentIsland />
      </div>
      <!-- Kept once used: closing the card never stops a reply, nor loses what is typed. -->
      <section
        v-if="chatUsed"
        v-show="leftIslandOpen && chatShown"
        data-test-id="island-chat"
        data-canvas-obstacle
        data-slot="chat-card"
        :aria-label="panels.ai"
        :class="styles.chat()"
      >
        <ChatPanel floating @close="closeLeftIsland" />
      </section>
    </template>
    <section
      v-if="leftIslandOpen && !chatShown"
      data-test-id="island-left"
      data-canvas-obstacle
      data-side="left"
      :aria-label="editor.leftPanel"
      :class="styles.card()"
    >
      <LayersPanel without-agent />
    </section>
    <section
      v-if="propertiesShown"
      data-test-id="island-properties"
      data-canvas-obstacle
      data-side="right"
      :aria-label="editor.properties"
      :class="styles.card()"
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
    <TimelinePanel v-if="timeline.open" floating />
    <EditorTopBar islands />
    <div :class="styles.banners()">
      <CheckpointPreviewBanner :store="store" class="panel-float rounded-lg" />
      <AppBanners v-if="IS_TAURI" />
    </div>
    <VariablesCover class="z-40" />
  </div>
</template>
