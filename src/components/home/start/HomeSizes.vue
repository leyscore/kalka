<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, vTestId } from '@kalka/vue'

import { FRAME_PRESETS, startBlank, startWithFrame, type FramePresetID } from '@/app/home/start'
import { homeSizes, sizeSheet } from '@/theme/home/start'

/** The sizes to start a design with, as blank sheets in their proportions, and a free one. */
const { welcome } = useI18n()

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
    <span id="home-sizes" class="text-sm text-muted">{{ welcome.startWithSize }}</span>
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
        data-test-id="home-preset-custom"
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
</template>
