<script setup lang="ts">
import { DEFAULT_SHAPE_FILL } from '@kalka/core/constants'
import type { BlendMode, Fill } from '@kalka/scene-graph'
import { useHoverPreview, useOkHCL } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import FillBlendMode from '@/components/properties/blend-mode/FillBlendMode.vue'
import ListSection from '@/components/properties/item-list/ListSection.vue'
import { topFirst } from '@/components/properties/item-list/order'
import { paintOkHCL } from '@/components/properties/paint/okhcl'
import PaintRow from '@/components/properties/paint/PaintRow.vue'

const store = useEditorStore()
const okhcl = useOkHCL()
const preview = useHoverPreview(store, 'Preview fill')

/** Shows a fill's blend mode on the selection while it is hovered; `null` takes it away. */
function previewBlend(index: number, blendMode: BlendMode | null) {
  if (blendMode === null) return preview([], null)
  preview([...store.state.selectedIds], (id) => {
    const fills = store.graph.getNode(id)?.fills ?? []
    return {
      fills: fills.map((fill, at) => (at === index ? { ...fill, blendMode } : fill))
    }
  })
}

/** A fill that mixes in its own way says so in its row; the others keep it in their picker. */
const blends = ({ blendMode = 'NORMAL' }: Fill) => blendMode !== 'NORMAL'

function chooseBlend(
  actions: { patch: (index: number, changes: Partial<Fill>) => void },
  index: number,
  blendMode: BlendMode,
  flush: () => void
) {
  actions.patch(index, { blendMode })
  flush()
}
</script>

<template>
  <ListSection
    v-slot="{ actions, activeNode, flush, rows, selectedNodeIds }"
    list="fills"
    :create="() => DEFAULT_SHAPE_FILL"
  >
    <div
      v-for="{ item: fill, index } in topFirst(rows)"
      :key="`${index}:${fill.visible ? 'visible' : 'hidden'}`"
    >
      <PaintRow
        class="items-start"
        list="fills"
        :paint="fill"
        :index="index"
        :node-ids="selectedNodeIds"
        :okhcl="paintOkHCL(okhcl, activeNode, 'fills', index)"
        :flush="flush"
        @replace="actions.update(index, $event)"
        @recolor="actions.update(index, { ...fill, color: $event })"
        @opacity="actions.patch(index, { opacity: $event })"
      >
        <template #settings>
          <FillBlendMode
            compact
            :mode="fill.blendMode"
            :preview="(mode) => previewBlend(index, mode)"
            @choose="chooseBlend(actions, index, $event, flush)"
          />
        </template>
        <template v-if="blends(fill)" #details>
          <FillBlendMode
            :mode="fill.blendMode"
            :preview="(mode) => previewBlend(index, mode)"
            @choose="chooseBlend(actions, index, $event, flush)"
          />
        </template>
      </PaintRow>
    </div>
  </ListSection>
</template>
