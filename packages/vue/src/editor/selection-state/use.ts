import { computed } from 'vue'

import {
  canCreateSlot as canBecomeSlot,
  readIcon,
  slotOwner,
  slotPropertyId
} from '@kalka/scene-graph'

import { useEditor } from '#vue/editor/context'
import { useSelectedNodeState } from '#vue/editor/selection-state/nodes'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/**
 * What the current editor has selected, for components to render from without reading the graph:
 * the layers, how many there are and of what kind.
 */
export function useSelectionState() {
  const editor = useEditor()
  const { node: selectedNode, nodes: selectedNodes } = useSelectedNodeState(editor)
  const selectedIds = useSceneComputed(() => editor.state.selectedIds)
  const selectedCount = computed(() => selectedIds.value.size)
  const selectedNodeType = computed(() => selectedNode.value?.type ?? null)

  return {
    editor,
    selectedIds,
    selectedCount,
    hasSelection: computed(() => selectedCount.value > 0),
    selectedNode,
    /** Copies of the selected layers, updated field by field as the layers change. */
    selectedNodes,
    selectedNodeType,
    isInstance: computed(() => selectedNodeType.value === 'INSTANCE'),
    isComponent: computed(() => selectedNodeType.value === 'COMPONENT'),
    isGroup: computed(() => selectedNodeType.value === 'GROUP'),
    /** Whether the selection holds an icon, which can be detached into plain artwork. */
    isIcon: useSceneComputed(() => editor.getSelectedNodes().some((layer) => readIcon(layer))),
    canCreateComponentSet: useSceneComputed(() => {
      const ids = [...selectedIds.value]
      return ids.length > 1 && ids.every((id) => editor.graph.getNode(id)?.type === 'COMPONENT')
    }),
    // A frame of a main component becomes a slot; other sibling layers there are wrapped in one.
    canCreateSlot: useSceneComputed(() => {
      const layers = editor.getSelectedNodes()
      const first = layers.at(0)
      const fits = layers.every(
        (layer) => layer.parentId === first?.parentId && !slotPropertyId(layer)
      )
      if (!first || !fits) return false
      const isFrameReady = layers.length === 1 && canBecomeSlot(editor.graph, first)
      return isFrameReady || slotOwner(editor.graph, first) !== undefined
    })
  }
}
