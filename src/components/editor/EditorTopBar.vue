<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'

import { formatShortcut, useI18n } from '@kalka/vue'

import { useAIChat } from '@/app/ai/chat/use'
import { openFolderFile } from '@/app/document/folder/view'
import { useEditorStore } from '@/app/editor/active-store'
import { aiHidden } from '@/app/settings/preferences/store'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { useDocumentNameRename } from '@/app/shell/menu/document-name'
import { appMenuShortcut, appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { toggleIslands } from '@/app/shell/workspace/islands'
import { useTabsHost } from '@/app/tabs/placement'
import CollabPanel from '@/components/collab-panel/CollabPanel.vue'
import FolderFileBar from '@/components/folder/FolderFileBar.vue'
import NotificationBell from '@/components/notifications/NotificationBell.vue'
import AgentInbox from '@/components/presence/AgentInbox.vue'
import AppMenu from '@/components/shell/AppMenu.vue'
import TabBar from '@/components/TabBar.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { BREAKPOINTS_UI, IS_TAURI } from '@/constants'
import { editorTopBar } from '@/theme/editor-top-bar'

import BreakpointSwitcher from './BreakpointSwitcher.vue'
import WorkspaceLayoutMenu from './WorkspaceLayoutMenu.vue'
import ZoomDropdown from './ZoomDropdown.vue'

/**
 * Over the full-screen canvas the bar breaks into islands: the agents and the panels have cards of
 * their own there, so it keeps the zoom, the way out, the preview and sharing.
 */
const { islands = false } = defineProps<{ islands?: boolean }>()
const store = useEditorStore()
const { editor, menu, panels } = useI18n()
const { activeTab, isConfigured } = useAIChat()
// The tabs live here, so the editor has a single bar. In the desktop app that bar is also the
// window's title bar: it moves the window and keeps clear of the window controls.
useTabsHost()
const styles = computed(() => editorTopBar({ titleBar: IS_TAURI, islands }))

const { rename, editingName, startRename, commitRename } = useDocumentNameRename(store)
const nameInput = useTemplateRef<HTMLInputElement>('nameInput')
watch(nameInput, (input) => {
  if (input) void rename.focusInput(input)
})

const islandsShortcut = appMenuShortcutLabel('toggle-islands') ?? ''

// Without an agent the panel itself offers to connect one, so the button only opens it.
const { toggleAgent } = useLeftPanel()
</script>

<template>
  <header
    data-test-id="editor-top-bar"
    :data-title-bar="IS_TAURI || undefined"
    :class="styles.root()"
  >
    <div :class="styles.start()">
      <AppMenu>
        <TabBar embedded :renaming="editingName" @rename="startRename">
          <template #rename>
            <input
              ref="nameInput"
              data-test-id="app-document-name-input"
              class="w-32 min-w-0 rounded-md border border-accent bg-input px-1 py-0.5 text-[13px] text-surface outline-none"
              :value="store.state.documentName"
              @blur="commitRename($event)"
              @keydown="rename.onKeydown"
            />
          </template>
        </TabBar>
      </AppMenu>
    </div>
    <!-- The middle says what has the canvas's place: the design's screens, or a file of the folder. -->
    <div :class="styles.middle()">
      <FolderFileBar v-if="openFolderFile" />
      <BreakpointSwitcher v-else-if="BREAKPOINTS_UI" />
    </div>
    <div :class="styles.end()">
      <AgentInbox v-if="!aiHidden && !islands" />
      <IconButton
        v-if="!aiHidden && !islands"
        :label="panels.ai"
        side="bottom"
        data-test-id="editor-agent"
        :active="activeTab === 'ai'"
        :class="styles.action({ class: 'relative' })"
        @click="toggleAgent"
      >
        <icon-hugeicons-sparkle class="size-4" />
        <span
          aria-hidden="true"
          :data-connected="isConfigured || undefined"
          :class="styles.agentStatus()"
        />
      </IconButton>
      <!-- The dropdown pushes itself to the end of a tab row; here its neighbours set its place. -->
      <div v-if="!openFolderFile" class="flex shrink-0">
        <ZoomDropdown />
      </div>
      <IconButton
        v-if="islands"
        :label="editor.leaveFullCanvas({ shortcut: islandsShortcut })"
        side="bottom"
        data-test-id="islands-leave"
        :class="styles.action()"
        @click="toggleIslands(store)"
      >
        <icon-hugeicons-arrow-shrink-02 class="size-4" />
      </IconButton>
      <IconButton
        v-if="!islands"
        :label="`${menu.toggleUI} (${appMenuShortcutLabel('toggle-ui')})`"
        side="bottom"
        data-test-id="app-toggle-ui"
        :class="styles.action()"
        @click="store.state.showUI = !store.state.showUI"
      >
        <icon-hugeicons-panel-left class="size-[15px]" />
      </IconButton>
      <WorkspaceLayoutMenu v-if="!islands" :button-class="styles.action()" />
      <IconButton
        v-if="!openFolderFile"
        :label="
          editor.startPreview({
            shortcut: formatShortcut(appMenuShortcut('toggle-preview')) ?? ''
          })
        "
        side="bottom"
        data-test-id="editor-start-preview"
        :class="styles.action()"
        @click="store.startPlay()"
      >
        <icon-hugeicons-play class="size-3.5" />
      </IconButton>
      <NotificationBell :button-class="styles.action()" />
      <!-- Sized by its content: on its own the panel stretches to push Share to the far edge. -->
      <div class="flex shrink-0">
        <CollabPanel />
      </div>
    </div>
  </header>
</template>
