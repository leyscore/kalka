import { computed } from 'vue'

import {
  canCreateSlot as canBecomeSlot,
  readIcon,
  slotOwner,
  slotPropertyId,
  type SceneNode
} from '@kalka/scene-graph'

import { useEditor } from '#vue/editor/context'
import { useSelectedNodeState } from '#vue/editor/selection-state/nodes'
import { useSceneComputed } from '#vue/internal/scene-computed/use'
import { everySelected, firstTwoSelected, someSelected } from '#vue/internal/selected-layers'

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
    /** Enables Detach icon. */
    isIcon: useSceneComputed(() => someSelected(editor, (layer) => Boolean(readIcon(layer)))),
    canCreateComponentSet: useSceneComputed(() => {
      const ids = [...selectedIds.value]
      return ids.length > 1 && ids.every((id) => editor.graph.getNode(id)?.type === 'COMPONENT')
    }),
    // Inside a main component, one frame turns into a slot itself; several siblings get a new slot
    // around them.
    canCreateSlot: useSceneComputed(() => {
      const [first, second] = firstTwoSelected(editor)
      const fits = (layer: Readonly<SceneNode>) =>
        layer.parentId === first?.parentId && !slotPropertyId(layer)
      if (!first || !everySelected(editor, fits)) return false
      const isFrameReady = !second && canBecomeSlot(editor.graph, first)
      return isFrameReady || slotOwner(editor.graph, first) !== undefined
    })
  }
}
