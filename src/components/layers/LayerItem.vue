<script setup lang="ts">
import { computed } from 'vue'

import { useLayerTree, type LayerDragInstruction, type LayerNode } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { LayerIssueMark } from '@/app/editor/design-check/layers'

import LayerRow, { type LayerDropPosition } from './LayerRow.vue'

/** A layer of the open document in its tree: what the row shows of it, and what its parts do. */
const { layer } = defineProps<{
  layer: LayerNode
  level: number
  foldable: boolean
  expanded: boolean
  issue?: LayerIssueMark
}>()
const emit = defineEmits<{ rename: [] }>()

const DROP_POSITIONS: Record<LayerDragInstruction['type'], LayerDropPosition> = {
  'reorder-above': 'above',
  'reorder-below': 'below',
  'make-child': 'child'
}

const store = useEditorStore()
const tree = useLayerTree()
const { focused } = tree

const selected = computed(() => tree.selectedIds.value.has(layer.id))
const dragging = computed(() => tree.draggingId.value === layer.id)
const drop = computed(() => {
  const target = tree.instruction.value
  return target && tree.instructionTargetId.value === layer.id
    ? DROP_POSITIONS[target.type]
    : undefined
})

/**
 * What the layer is in the page's HTML, when its name does not already say it: its first class,
 * else its tag. A quiet reminder that layers are elements, without renaming anything.
 */
const element = computed(() => {
  // The graph is not reactive; the scene version tells when it changed.
  void store.state.sceneVersion
  const { htmlClasses, htmlTag } = store.graph.getNode(layer.id) ?? {}
  const first = htmlClasses?.at(0)
  if (first && first !== layer.name) return `.${first}`
  return htmlTag && htmlTag !== layer.name ? htmlTag : undefined
})
</script>

<template>
  <LayerRow
    :layer
    :level
    :foldable
    :expanded
    :selected
    :focused
    :dragging
    :drop
    :element
    :issue
    @fold="tree.toggleExpand(layer.id)"
    @toggle-lock="tree.toggleLock(layer.id)"
    @toggle-visibility="tree.toggleVisibility(layer.id)"
    @rename="emit('rename')"
  />
</template>
