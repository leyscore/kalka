<script setup lang="ts">
import { TreeItem, TreeRoot, TreeVirtualizer } from 'reka-ui'
import { reactive, ref } from 'vue'

import { useInlineRename, type LayerNode } from '@kalka/vue'

import LayerRenameRow from '@/components/layers/LayerRenameRow.vue'
import LayerRow from '@/components/layers/LayerRow.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { LAYER_ROW_HEIGHT } from '@/theme/layers/tree'

const FRAMES = 100

const shown = { layoutMode: 'NONE', visible: true, locked: false } as const
/** Frames that hold one rectangle each, in a tree with nothing of the editor around it. */
const frames = reactive(
  Array.from({ length: FRAMES }, (_, at): LayerNode => {
    const child: LayerNode = {
      id: `child-${at}`,
      name: `Child ${at + 1}`,
      type: 'RECTANGLE',
      ...shown
    }
    return { id: `node-${at}`, name: `Layer ${at + 1}`, type: 'FRAME', ...shown, children: [child] }
  })
)
const layers = new Map(
  frames.flatMap((frame) => [frame, ...(frame.children ?? [])]).map((layer) => [layer.id, layer])
)

function layerAt(key: string): LayerNode {
  const layer = layers.get(key)
  if (!layer) throw new Error(`No layer ${key} in the story`)
  return layer
}

const selected = ref(frames.slice(0, 1))
const focused = ref(true)
const edit = useInlineRename<string>((id, name) => {
  layerAt(id).name = name
})

function keepFold(event: CustomEvent<{ originalEvent: Event }>) {
  if (event.detail.originalEvent.type === 'click') event.preventDefault()
}
</script>

<template>
  <TreeRoot
    v-model="selected"
    :items="frames"
    :get-key="(layer) => layer.id"
    multiple
    class="h-80 w-72 overflow-y-auto bg-panel"
    aria-label="Layers"
    @focusin="focused = true"
    @focusout="focused = false"
  >
    <TreeVirtualizer
      v-slot="{ item }"
      :estimate-size="LAYER_ROW_HEIGHT"
      :text-content="(layer) => layer.name"
    >
      <TreeItem
        v-slot="{ isSelected, isExpanded, handleToggle }"
        v-bind="item.bind"
        as-child
        @toggle="keepFold"
      >
        <LayerRenameRow
          v-if="edit.editingId.value === item._id"
          :layer="layerAt(item._id)"
          :level="item.level"
          :foldable="item.hasChildren"
          :expanded="isExpanded"
          :edit
          @fold="handleToggle"
        />
        <LayerRow
          v-else
          :layer="layerAt(item._id)"
          :level="item.level"
          :foldable="item.hasChildren"
          :expanded="isExpanded"
          :selected="isSelected"
          :focused
          @fold="handleToggle"
          @toggle-lock="layerAt(item._id).locked = !layerAt(item._id).locked"
          @toggle-visibility="layerAt(item._id).visible = !layerAt(item._id).visible"
          @rename="edit.start(item._id, layerAt(item._id).name)"
        />
      </TreeItem>
    </TreeVirtualizer>
  </TreeRoot>
  <AppButton class="mt-3">Outside tree</AppButton>
</template>
