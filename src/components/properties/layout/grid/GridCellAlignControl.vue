<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import { alignmentLabels } from '../alignment/labels'
import LayoutAlignmentControl from '../alignment/LayoutAlignmentControl.vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const PLACES = ['MIN', 'CENTER', 'MAX'] as const
type Place = (typeof PLACES)[number]

/** Unset alignment sits at the cell's start, as an explicitly sized child does in CSS grid. */
const placeOf = (align: string): Place => PLACES.find((place) => place === align) ?? 'MIN'

/** The places in the cell: `primary` runs across it, `counter` down it. */
const cells = computed(() => {
  const across = placeOf(ctx.node.gridChildHorizontalAlign)
  const down = placeOf(ctx.node.layoutAlignSelf)
  return alignmentLabels(panels.value).map((label, index) => {
    const primary = PLACES[index % PLACES.length]
    const counter = PLACES[Math.floor(index / PLACES.length)]
    return { primary, counter, label, active: primary === across && counter === down }
  })
})

function place(across: string, down: string) {
  const changes = {
    gridChildHorizontalAlign: placeOf(across),
    layoutAlignSelf: placeOf(down)
  }
  ctx.editor.updateNodeWithUndo(ctx.node.id, changes, 'Change alignment in cell')
}
</script>

<template>
  <div class="mt-2">
    <label class="mb-1 block text-[11px] text-muted">{{ panels.alignmentInCell }}</label>
    <LayoutAlignmentControl
      data-test-id="grid-cell-alignment"
      :cells="cells"
      :label="panels.alignmentInCell"
      @select="place"
    />
  </div>
</template>
