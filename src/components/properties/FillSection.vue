<script setup lang="ts">
import { DEFAULT_SHAPE_FILL } from '@kalka/core/constants'
import type { BlendMode } from '@kalka/scene-graph'
import { useHoverPreview, useI18n, useOkHCL } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useBlendModeOptions } from '@/components/properties/blend-mode/use'
import ListSection from '@/components/properties/item-list/ListSection.vue'
import { topFirst } from '@/components/properties/item-list/order'
import { paintOkHCL } from '@/components/properties/paint/okhcl'
import PaintRow from '@/components/properties/paint/PaintRow.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const { panels } = useI18n()
const store = useEditorStore()
const okhcl = useOkHCL()
const blendModes = useBlendModeOptions()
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
        <template #details>
          <PanelFieldGroup :label="panels.blendMode">
            <AppSelect
              :model-value="fill.blendMode ?? 'NORMAL'"
              :options="blendModes"
              :label="panels.blendMode"
              data-property="fill-blend-mode"
              :preview="(blendMode: BlendMode | null) => previewBlend(index, blendMode)"
              @update:model-value="
                (blendMode: BlendMode) => {
                  actions.patch(index, { blendMode })
                  flush()
                }
              "
            />
          </PanelFieldGroup>
        </template>
      </PaintRow>
    </div>
  </ListSection>
</template>
