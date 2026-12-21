<script setup lang="ts">
import { computed, ref } from 'vue'
import IconColumns from '~icons/hugeicons/layout-3-column'
import IconSquares from '~icons/hugeicons/layout-grid'
import IconRows from '~icons/hugeicons/rows-3'

import type { LayoutGrid } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { guideView, withAlignment, withPattern } from '@/app/editor/layout/guides'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import GuideColor from './GuideColor.vue'
import GuideNumbers from './GuideNumbers.vue'
import { guideSummary, patternChoices } from './labels'

/**
 * A list of layout guides with Figma's controls, for a frame's guides or a grid style's. An edit
 * is a `change`; a drag sends each step as `scrub`, then `scrubEnd` with the guides it started
 * from.
 */
const { grids } = defineProps<{ grids: readonly LayoutGrid[] }>()
const emit = defineEmits<{
  change: [grids: LayoutGrid[], label: string]
  scrub: [grids: LayoutGrid[]]
  scrubEnd: [before: LayoutGrid[], label: string]
}>()
const { panels } = useI18n()

const PATTERN_ICONS = { GRID: IconSquares, COLUMNS: IconColumns, ROWS: IconRows }
const EDIT = 'Edit layout guide'

// Figma lists the newest guide first.
const guides = computed(() =>
  grids.map((grid, index) => ({ grid, index, view: guideView(grid) })).reverse()
)
/** The one guide whose settings show. */
const opened = ref<number>()

/** The list with one guide changed; the others stay the same objects. */
function edited(index: number, changes: Partial<LayoutGrid>): LayoutGrid[] {
  return grids.map((grid, at) => (at === index ? { ...grid, ...changes } : grid))
}

function remove(index: number) {
  opened.value = undefined
  emit('change', grids.toSpliced(index, 1), 'Remove layout guide')
}
</script>

<template>
  <div v-for="{ grid, index, view } in guides" :key="index" data-layout-guide>
    <!-- A hidden guide's row fades, as Figma's does, so its state reads without the eye icon. -->
    <PanelItemRow :ui="{ content: view.hidden ? 'opacity-50' : '' }">
      <div class="flex min-w-0 flex-1 items-center gap-1.5">
        <Tip :label="panels.gridSettings">
          <IconButton
            :label="panels.gridSettings"
            :active="opened === index"
            :aria-expanded="opened === index"
            data-property="layout-guide-settings"
            @click="opened = opened === index ? undefined : index"
          >
            <component :is="PATTERN_ICONS[view.pattern]" class="size-3.5" />
          </IconButton>
        </Tip>
        <AppSelect
          class="min-w-0 flex-1"
          :model-value="view.pattern"
          :options="patternChoices(panels)"
          :display-label="guideSummary(panels, view)"
          :label="panels.layoutGrids"
          data-property="layout-guide-pattern"
          @update:model-value="
            emit('change', edited(index, withPattern(grid, $event)), 'Change grid pattern')
          "
        />
      </div>
      <template #rail>
        <IconButton
          :label="panels.toggleVisibility"
          :active="view.hidden"
          @click="emit('change', edited(index, { visible: view.hidden }), 'Toggle layout guide')"
        >
          <icon-hugeicons-eye-off v-if="view.hidden" class="size-3.5" />
          <icon-hugeicons-eye v-else class="size-3.5" />
        </IconButton>
        <IconButton :label="panels.removeLayoutGrid" @click="remove(index)">
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </template>
    </PanelItemRow>

    <div
      v-if="opened === index"
      class="flex flex-col gap-1.5 py-2"
      data-slot="layout-guide-settings"
    >
      <GuideNumbers
        :guide="view"
        @align="emit('change', edited(index, withAlignment(grid, $event)), 'Change grid type')"
        @scrub="(field, value) => emit('scrub', edited(index, { [field]: value }))"
        @scrub-end="
          (field, previous) => emit('scrubEnd', edited(index, { [field]: previous }), EDIT)
        "
      />
      <GuideColor
        :color="view.color"
        @change="emit('change', edited(index, { color: $event }), 'Change grid color')"
      />
    </div>
  </div>
</template>
