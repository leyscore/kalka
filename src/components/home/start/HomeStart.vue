<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n, vTestId } from '@kalka/vue'

import { FRAME_PRESETS, startBlank, startWithFrame, type FramePresetID } from '@/app/home/start'
import { importClaudeDesignDialog, openFileDialog, openFolderDialog } from '@/app/shell/menu/use'
import { isTauri } from '@/app/tauri/env'
import HomeJoinRoom from '@/components/home/search/HomeJoinRoom.vue'
import { homeAction, homeActions, homeSizes, sizeSheet } from '@/theme/home/start'

import HomeOpenURLDialog from './HomeOpenURLDialog.vue'
import HomePasteHTMLDialog from './HomePasteHTMLDialog.vue'

/**
 * Under the request on Home: the sizes to start a design with, as blank sheets, then the ways to
 * bring something in.
 */
const { welcome, menu } = useI18n()
const pasteOpen = ref(false)
const urlOpen = ref(false)
/** Folders open through the desktop app's file system access. */
const canOpenFolder = isTauri()

/** The longest side of a sheet, in pixels; the other side follows the preset's ratio. */
const FRAME_SIDE = 52
/** Below this a sheet is hard to see. */
const FRAME_MIN = 20

const size = sizeSheet()
const custom = sizeSheet({ custom: true })

const presets = computed(() => {
  const w = welcome.value
  const names: Record<FramePresetID, string> = {
    desktop: w.presetDesktop,
    laptop: w.presetLaptop,
    tablet: w.presetTablet,
    mobile: w.presetMobile,
    social: w.presetSocial
  }
  return FRAME_PRESETS.map((preset) => {
    const scale = FRAME_SIDE / Math.max(preset.width, preset.height)
    return {
      ...preset,
      name: names[preset.id],
      frame: {
        width: `${Math.max(FRAME_MIN, Math.round(preset.width * scale))}px`,
        height: `${Math.max(FRAME_MIN, Math.round(preset.height * scale))}px`
      }
    }
  })
})
</script>

<template>
  <div class="flex w-full flex-col items-center gap-2.5">
    <span id="home-sizes" class="text-sm text-muted">{{ welcome.orStartWithSize }}</span>
    <div aria-labelledby="home-sizes" role="group" :class="homeSizes">
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        :class="size.root()"
        v-test-id="`home-preset-${preset.id}`"
        @click="startWithFrame(preset.name, preset.width, preset.height)"
      >
        <span :class="size.stand()" aria-hidden="true">
          <span :class="size.sheet()" :style="preset.frame" />
        </span>
        <span :class="size.name()">{{ preset.name }}</span>
        <span :class="size.detail()">{{ preset.width }} × {{ preset.height }}</span>
      </button>
      <button
        type="button"
        :class="custom.root()"
        data-test-id="home-new-document"
        @click="startBlank"
      >
        <span :class="custom.stand()" aria-hidden="true">
          <span :class="custom.sheet()"><icon-hugeicons-plus class="size-4" /></span>
        </span>
        <span :class="custom.name()">{{ welcome.presetCustom }}</span>
        <span :class="custom.detail()">{{ welcome.presetCustomHint }}</span>
      </button>
    </div>
  </div>

  <div :class="homeActions">
    <HomeJoinRoom />
    <button type="button" :class="homeAction" data-test-id="home-open-file" @click="openFileDialog">
      <icon-hugeicons-file-import class="size-4" />{{ menu.open }}
    </button>
    <button
      v-if="canOpenFolder"
      type="button"
      :class="homeAction"
      data-test-id="home-open-folder"
      @click="openFolderDialog"
    >
      <icon-hugeicons-folder-open class="size-4" />{{ menu.openFolder }}
    </button>
    <!-- Open takes a .fig too; someone coming from Figma looks for the word Import. -->
    <button
      type="button"
      :class="homeAction"
      data-test-id="home-import-figma"
      @click="openFileDialog"
    >
      <icon-hugeicons-figma class="size-4" />{{ welcome.importFigma }}
    </button>
    <button
      type="button"
      :class="homeAction"
      data-test-id="home-import-claude-design"
      @click="importClaudeDesignDialog"
    >
      <icon-hugeicons-sparkles class="size-4" />{{ menu.importClaudeDesign }}
    </button>
    <button
      type="button"
      :class="homeAction"
      data-test-id="home-paste-html"
      @click="pasteOpen = true"
    >
      <icon-hugeicons-code-xml class="size-4" />{{ welcome.pasteHTML }}
    </button>
    <button type="button" :class="homeAction" data-test-id="home-open-url" @click="urlOpen = true">
      <icon-hugeicons-link-01 class="size-4" />{{ welcome.openURL }}
    </button>
  </div>

  <HomePasteHTMLDialog v-model:open="pasteOpen" />
  <HomeOpenURLDialog v-model:open="urlOpen" />
</template>
