<script setup lang="ts">
import { computed } from 'vue'
import IconVertical from '~icons/hugeicons/arrow-down-02'
import IconHorizontal from '~icons/hugeicons/arrow-right-02'
import IconGrid from '~icons/hugeicons/layout-grid'
import IconFreeform from '~icons/hugeicons/move'

import type { LayoutMode } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import IconSegments, { type IconSegment } from '@/components/properties/fields/IconSegments.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const flows = computed<IconSegment<LayoutMode>[]>(() => [
  { value: 'NONE', label: panels.value.freeform, icon: IconFreeform },
  { value: 'VERTICAL', label: panels.value.layoutVertical, icon: IconVertical },
  {
    value: 'HORIZONTAL',
    label: panels.value.layoutHorizontal,
    icon: IconHorizontal
  },
  { value: 'GRID', label: panels.value.layoutGrid, icon: IconGrid }
])
const wraps = computed(() => ctx.node.layoutWrap === 'WRAP')

function toggleWrap() {
  const { id, primaryAxisAlign } = ctx.node
  // Lines that wrap cannot spread their layers apart, so an automatic gap packs them instead.
  const packs = !wraps.value && primaryAxisAlign === 'SPACE_BETWEEN'
  ctx.editor.updateNodeWithUndo(
    id,
    {
      layoutWrap: wraps.value ? 'NO_WRAP' : 'WRAP',
      primaryAxisAlign: packs ? 'MIN' : primaryAxisAlign
    },
    'Toggle layout wrap'
  )
}
</script>

<template>
  <div class="mb-1.5 flex items-center gap-1.5">
    <IconSegments
      :value="ctx.node.layoutMode"
      :segments="flows"
      :label="panels.flow"
      :ui="{ root: 'flex min-w-0 flex-1' }"
      @choose="ctx.editor.setLayoutMode(ctx.node.id, $event)"
    />
    <IconButton
      v-if="ctx.isFlex"
      size="xs"
      class="-mr-[5px]"
      :label="panels.layoutWrap"
      :active="wraps"
      @click="toggleWrap"
    >
      <icon-hugeicons-text-wrap class="size-3.5" />
    </IconButton>
  </div>
</template>
