<script setup lang="ts">
import { TreeRoot } from 'reka-ui'
import { computed, proxyRefs, ref } from 'vue'

import { useEditor } from '#vue/editor/context'
import { provideLayerTree } from '#vue/primitives/LayerTree/context'
import type { LayerNode, LayerTreeActions, LayerTreeEmits } from '#vue/primitives/LayerTree/types'
import { useLayerDrag } from '#vue/primitives/LayerTree/useLayerDrag'
import { useLayerRows } from '#vue/primitives/LayerTree/useLayerRows'
import { useLayerSelection } from '#vue/primitives/LayerTree/useLayerSelection'

const { indentPerLevel = 16 } = defineProps<{
  /** How far each level is set in, in pixels. */
  indentPerLevel?: number
}>()
const emit = defineEmits<LayerTreeEmits>()

const editor = useEditor()
const { expand, reveal, toggle, ...rows } = useLayerRows(editor)
const { expanded, items, visibleRows } = rows
const { setupItem, ...drag } = useLayerDrag(editor, indentPerLevel, (id) => expand(id))
const selection = useLayerSelection(editor, { rows: () => visibleRows.value, reveal })
const selectedIds = computed(() => editor.state.selectedIds)
const focused = ref(false)

/** An edit of a layer that is made in the document, and that the owner hears of first. */
const reported =
  (event: 'toggleVisibility' | 'toggleLock', edit: (id: string) => void) => (id: string) => {
    emit(event, id)
    edit(id)
  }

const actions: LayerTreeActions = {
  select(id, keys) {
    const mode = typeof keys === 'boolean' ? { additive: keys, range: false } : keys
    emit('select', id, mode.additive)
    selection.select(id, mode)
  },
  toggleExpand(id) {
    emit('toggleExpand', id)
    toggle(id)
  },
  setFocused(value) {
    focused.value = value
  },
  setVirtualizer: selection.setVirtualizer
}

const slotState = proxyRefs({ ...rows, ...drag, selectedIds, focused })

provideLayerTree({
  ...rows,
  ...drag,
  ...actions,
  editor,
  selectedIds,
  focused,
  indentPerLevel,
  setupDrag: setupItem,
  setRowRef: selection.setRowRef,
  toggleVisibility: reported('toggleVisibility', (id) => editor.toggleNodeVisibility(id)),
  toggleLock: reported('toggleLock', (id) => editor.toggleNodeLock(id)),
  rename(id, name) {
    emit('rename', id, name)
    editor.renameNode(id, name)
  }
})
</script>

<template>
  <TreeRoot
    v-slot="{ flattenItems }"
    v-model:expanded="expanded"
    as="div"
    class="flex min-h-0 flex-1 flex-col overflow-hidden"
    :items
    :get-key="(layer: LayerNode) => layer.id"
    :get-children="(layer: LayerNode) => layer.children"
  >
    <slot v-bind="slotState" :flatten-items :actions />
  </TreeRoot>
</template>
