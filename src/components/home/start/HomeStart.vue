<script setup lang="ts">
import { PopoverTrigger } from 'reka-ui'
import { ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { startBlank } from '@/app/home/start'
import { aiHidden } from '@/app/settings/preferences/store'
import { importClaudeDesignDialog, openFileDialog, openFolderDialog } from '@/app/shell/menu/use'
import { isTauri } from '@/app/tauri/env'
import HomeJoinRoom from '@/components/home/search/HomeJoinRoom.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { homeAction, homeActions, homeWay, homeWays } from '@/theme/home/start'

import HomeOpenURLDialog from './HomeOpenURLDialog.vue'
import HomePasteHTMLDialog from './HomePasteHTMLDialog.vue'
import HomeSizes from './HomeSizes.vue'

/**
 * Under the request on Home, one line: a new project, a folder to open, and a panel with every
 * other way to start, the sizes first. Without the AI there is no request, so the sizes stay on
 * the page.
 */
const { welcome, menu } = useI18n()
const waysOpen = ref(false)
const pasteOpen = ref(false)
const urlOpen = ref(false)
/** Folders open through the desktop app's file system access; the web app opens a file. */
const canOpenFolder = isTauri()
const { content } = usePopoverUI({ content: homeWays.panel })

/** Puts the panel away, then starts what was chosen in it. */
function leaveFor(start: () => unknown): void {
  waysOpen.value = false
  void start()
}
</script>

<template>
  <HomeSizes v-if="aiHidden" />
  <AppPopover
    v-model:open="waysOpen"
    :surface="content"
    data-test-id="home-ways-panel"
    :aria-label="welcome.startOtherWays"
  >
    <template #anchor>
      <div :class="homeActions">
        <button
          type="button"
          :class="homeAction({ main: true })"
          data-test-id="home-new-document"
          @click="startBlank"
        >
          <icon-hugeicons-folder-add class="size-4" />{{ welcome.startNewProject }}
        </button>
        <button
          v-if="canOpenFolder"
          type="button"
          :class="homeAction()"
          data-test-id="home-open-folder"
          @click="openFolderDialog"
        >
          <icon-hugeicons-folder-open class="size-4" />{{ welcome.startOpenFolder }}
        </button>
        <button
          v-else
          type="button"
          :class="homeAction()"
          data-test-id="home-open-file"
          @click="openFileDialog"
        >
          <icon-hugeicons-file-import class="size-4" />{{ welcome.startOpenFile }}
        </button>
        <PopoverTrigger as-child>
          <button type="button" :class="homeAction()" data-test-id="home-ways">
            {{ welcome.startOtherWays }}<icon-hugeicons-chevron-down :class="homeWays.chevron" />
          </button>
        </PopoverTrigger>
      </div>
    </template>
    <HomeSizes v-if="!aiHidden" />
    <div :class="homeWays.list">
      <button
        v-if="canOpenFolder"
        type="button"
        :class="homeWay"
        data-test-id="home-open-file"
        @click="leaveFor(openFileDialog)"
      >
        <icon-hugeicons-file-import class="size-4" />{{ menu.open }}
      </button>
      <!-- Open takes a .fig too; someone coming from Figma looks for the word Import. -->
      <button
        type="button"
        :class="homeWay"
        data-test-id="home-import-figma"
        @click="leaveFor(openFileDialog)"
      >
        <icon-hugeicons-figma class="size-4" />{{ welcome.importFigma }}
      </button>
      <button
        type="button"
        :class="homeWay"
        data-test-id="home-import-claude-design"
        @click="leaveFor(importClaudeDesignDialog)"
      >
        <icon-hugeicons-sparkles class="size-4" />{{ menu.importClaudeDesign }}
      </button>
      <button
        type="button"
        :class="homeWay"
        data-test-id="home-paste-html"
        @click="leaveFor(() => (pasteOpen = true))"
      >
        <icon-hugeicons-code-xml class="size-4" />{{ welcome.pasteHTML }}
      </button>
      <button
        type="button"
        :class="homeWay"
        data-test-id="home-open-url"
        @click="leaveFor(() => (urlOpen = true))"
      >
        <icon-hugeicons-link-01 class="size-4" />{{ welcome.openURL }}
      </button>
      <HomeJoinRoom />
    </div>
  </AppPopover>

  <HomePasteHTMLDialog v-model:open="pasteOpen" />
  <HomeOpenURLDialog v-model:open="urlOpen" />
</template>
