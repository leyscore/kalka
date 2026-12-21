<script setup lang="ts">
import { computed, reactive, shallowRef, type ComponentPublicInstance } from 'vue'

import { useLayerTree } from '#vue/primitives/LayerTree/context'
import type { LayerRow, LayerTreeEmits } from '#vue/primitives/LayerTree/types'

const { node, level, hasChildren } = defineProps<LayerRow>()
const emit = defineEmits<LayerTreeEmits>()

const tree = useLayerTree()
const { draggingId, focused, instruction, instructionTargetId } = tree
/** The rows are listed raw; the one on screen follows what is edited in its layer. */
const layer = computed(() => reactive(node))
const isSelected = computed(() => tree.selectedIds.value.has(node.id))
const isDragging = computed(() => draggingId.value === node.id)
const padLeft = computed(() => `${tree.indentPerLevel * (level - 1)}px`)

const rowEl = shallowRef<HTMLElement | null>(null)

function holdRow(element: Element | ComponentPublicInstance | null) {
  rowEl.value = element instanceof HTMLElement ? element : null
  tree.setRowRef(node.id, rowEl.value)
}

tree.setupDrag(rowEl, () => ({ id: node.id, level, hasChildren, parentId: null }))

const actions = {
  select(additive: boolean) {
    emit('select', node.id, additive)
    tree.select(node.id, additive)
  },
  toggleExpand() {
    emit('toggleExpand', node.id)
    tree.toggleExpand(node.id)
  },
  toggleVisibility() {
    emit('toggleVisibility', node.id)
    tree.toggleVisibility(node.id)
  },
  toggleLock() {
    emit('toggleLock', node.id)
    tree.toggleLock(node.id)
  },
  rename(name: string) {
    emit('rename', node.id, name)
    tree.rename(node.id, name)
  }
}

defineExpose({ rowEl })
</script>

<template>
  <div :ref="holdRow" class="w-full" :data-node-id="node.id">
    <slot
      :node="layer"
      :level
      :has-children
      :is-selected
      :is-dragging
      :instruction
      :instruction-target-id
      :focused
      :pad-left
      :actions
    />
  </div>
</template>
