<script setup lang="ts">
import { computed } from 'vue'

import type { GridTrackSizing } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** A grid's columns or its rows: how each one sizes, and buttons to add and remove them. */
const { prop } = defineProps<{ prop: 'gridTemplateColumns' | 'gridTemplateRows' }>()

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const names = computed(() => {
  const p = panels.value
  return prop === 'gridTemplateColumns'
    ? { all: p.columns, add: p.addGridColumn, remove: p.removeGridColumn, initial: 'C' }
    : { all: p.rows, add: p.addGridRow, remove: p.removeGridRow, initial: 'R' }
})
const tracks = computed(() => ctx.node[prop])

/** The value a track starts with when it changes to a sizing: a share, or a size in pixels. */
const STARTING_VALUE: Record<GridTrackSizing, number> = { FR: 1, FIXED: 100, AUTO: 0 }

function resize(index: number, sizing: GridTrackSizing) {
  ctx.updateGridTrack(prop, index, { sizing, value: STARTING_VALUE[sizing] })
}
</script>

<template>
  <div class="mt-2">
    <div class="mb-1 flex items-center justify-between">
      <label class="text-[11px] text-muted">{{ names.all }}</label>
      <IconButton :label="names.add" @click="ctx.addTrack(prop)">
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </div>
    <div class="flex flex-col gap-1">
      <div v-for="(track, index) in tracks" :key="index" class="flex items-center gap-1">
        <span v-if="track.sizing === 'AUTO'" class="min-w-0 flex-1 px-1 text-xs text-muted">
          {{ ctx.trackLabel(track) }}
        </span>
        <NumberField
          v-else
          class="min-w-0 flex-1"
          :icon="`${names.initial}${index + 1}`"
          :suffix="track.sizing === 'FR' ? 'fr' : 'px'"
          :min="track.sizing === 'FR' ? 1 : 0"
          :model-value="track.value"
          @update:model-value="ctx.updateGridTrack(prop, index, { value: $event })"
        />
        <AppSelect
          :model-value="track.sizing"
          :options="ctx.trackSizingOptions"
          :ui="{ trigger: 'w-[104px] shrink-0' }"
          @update:model-value="resize(index, $event)"
        />
        <IconButton
          v-if="tracks.length > 1"
          :label="names.remove"
          @click="ctx.removeTrack(prop, index)"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </div>
    </div>
  </div>
</template>
