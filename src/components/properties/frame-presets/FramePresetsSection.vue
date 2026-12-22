<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { FRAME_PRESET_CATEGORIES } from '@/app/editor/frame-presets'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'

/** Shown while the frame tool is chosen: screen sizes by device, a click away from the canvas. */
const { panels } = useI18n()
const store = useEditorStore()

/** The device most designs are for, unfolded from the start. */
const [FIRST] = FRAME_PRESET_CATEGORIES
const ROW = 'flex w-full items-center text-left text-[11px] text-surface hover:bg-hover'
const fold = {
  root: 'border-b border-border',
  header: 'gap-0',
  trigger: `${ROW} h-9 gap-1.5 px-3`,
  icon: 'size-3',
  label: 'flex-1 truncate'
}
</script>

<template>
  <section :aria-label="panels.frame">
    <h2
      class="flex h-10 items-center border-b border-border px-3 text-[11px] font-semibold text-surface"
    >
      {{ panels.frame }}
    </h2>
    <AppCollapsible
      v-for="category in FRAME_PRESET_CATEGORIES"
      :key="category.labelKey"
      :open="category === FIRST"
      :label="panels[category.labelKey]"
      :ui="fold"
    >
      <ul class="pb-1.5">
        <li v-for="preset in category.presets" :key="preset.name">
          <button
            type="button"
            :class="[ROW, 'h-7 gap-2 px-7']"
            :data-frame-preset="preset.name"
            @click="store.createFrameFromPreset(preset)"
          >
            <span class="flex-1 truncate">{{ preset.name }}</span>
            <span class="shrink-0 text-muted tabular-nums">
              {{ preset.width }} × {{ preset.height }}
            </span>
          </button>
        </li>
      </ul>
    </AppCollapsible>
  </section>
</template>
