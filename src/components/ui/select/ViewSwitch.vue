<script setup lang="ts">
import { usePanelMessages } from '@kalka/vue'

import { namedChoices } from './choices'
import SegmentedControl from './SegmentedControl.vue'

/** Shows a collection as pictures in a grid, or as a list; other attributes go to the control. */
const { icon = 'size-3.5' } = defineProps<{
  /** Classes of the icons' size. */
  icon?: string
}>()
const view = defineModel<'grid' | 'list'>({ required: true })
const panels = usePanelMessages()
</script>

<template>
  <SegmentedControl
    v-model="view"
    :options="namedChoices(panels, { grid: 'gridView', list: 'listView' })"
  >
    <template #option="{ option }">
      <icon-hugeicons-layout-grid v-if="option.value === 'grid'" :class="icon" />
      <icon-hugeicons-list v-else :class="icon" />
    </template>
  </SegmentedControl>
</template>
