import { computed, shallowRef } from 'vue'

import { canMakeBooleanSourceNode, hasVisibleStrokeSourceNode } from '@kalka/core/canvas'
import type { SceneNode } from '@kalka/scene-graph'

import { useEditorEvent } from '#vue/editor/events/use'
import { useSelectionState } from '#vue/editor/selection-state/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/**
 * Which commands the current selection allows, one reactive boolean each, for menus, toolbars and
 * shortcuts to enable what works.
 */
export function useSelectionCapabilities() {
  const selection = useSelectionState()
  const { editor, selectedIds, selectedNode, selectedCount, hasSelection, isInstance } = selection
  const isSeveral = computed(() => selectedCount.value > 1)

  /** Whether there is a selection and every layer of it passes. */
  function every(test: (node: SceneNode) => boolean) {
    return useSceneComputed(() => {
      const nodes = editor.getSelectedNodes()
      return nodes.length > 0 && nodes.every(test)
    })
  }
  const hasOutline = (node: SceneNode) => canMakeBooleanSourceNode(node, editor.graph)
  const canFlatten = every(hasOutline)

  // `editor` may forward to whichever document is active, so its undo manager can be replaced.
  // Counting history events keeps the computed values below fresh either way.
  const historyVersion = shallowRef(0)
  useEditorEvent('history:changed', () => {
    historyVersion.value++
  })
  /** Vector edit mode keeps a history of its own, which the shortcut must still reach. */
  function inHistory(test: () => boolean) {
    return useSceneComputed(
      () => historyVersion.value >= 0 && (editor.state.nodeEditState != null || test())
    )
  }

  return {
    selectedIds,
    selectedNode,

    canCopy: hasSelection,
    canCut: hasSelection,
    canPaste: computed(() => true),
    canDelete: hasSelection,
    canDuplicate: hasSelection,
    canExportSelection: hasSelection,
    canSelectMatching: hasSelection,
    canZoomToSelection: hasSelection,
    canSelectAll: useSceneComputed(
      () => editor.graph.getChildren(editor.state.currentPageId).length > 0
    ),

    canGroup: isSeveral,
    canUngroup: selection.isGroup,
    canFrameSelection: hasSelection,
    canRemoveFrame: useSceneComputed(() => hasSelection.value && editor.canRemoveFrame()),
    canWrapInAutoLayout: hasSelection,
    canBringToFront: hasSelection,
    canSendToBack: hasSelection,
    canMoveToPage: useSceneComputed(() => hasSelection.value && editor.graph.getPages().length > 1),

    canToggleMask: hasSelection,
    canToggleVisibility: hasSelection,
    canToggleLock: hasSelection,
    canSetOpacity: hasSelection,
    canFlip: hasSelection,
    canResizeToFit: useSceneComputed(() => hasSelection.value && editor.canResizeToFit()),
    canDistribute: useSceneComputed(() => editor.canDistributeNodes([...editor.state.selectedIds])),
    canTidy: useSceneComputed(() => editor.canTidyNodes([...editor.state.selectedIds])),

    canFlatten,
    canBooleanOperation: computed(() => isSeveral.value && canFlatten.value),
    canOutlineText: every((node) => node.type === 'TEXT' && hasOutline(node)),
    canOutlineStroke: every(
      (node) => hasVisibleStrokeSourceNode(node, editor.graph) && hasOutline(node)
    ),

    canCreateComponent: hasSelection,
    canCreateMultipleComponents: isSeveral,
    canCreateComponentSet: selection.canCreateComponentSet,
    canCreateSlot: selection.canCreateSlot,
    canCreateInstance: computed(() => selectedNode.value?.type === 'COMPONENT'),
    canDetachInstance: isInstance,
    canDetachIcon: selection.isIcon,
    canGoToMainComponent: useSceneComputed(
      () => isInstance.value && !editor.canRestoreMainComponent()
    ),
    canRestoreMainComponent: useSceneComputed(
      () => isInstance.value && editor.canRestoreMainComponent()
    ),
    canPushChangesToMainComponent: useSceneComputed(
      () => isInstance.value && editor.canPushInstanceChanges()
    ),
    canResetAllChanges: useSceneComputed(() =>
      editor
        .getSelectedNodes()
        .some(
          ({ id, type }) => type === 'INSTANCE' && editor.getInstanceOverrideGroups(id).length > 0
        )
    ),

    canUndo: inHistory(() => editor.undo.canUndo),
    canRedo: inHistory(() => editor.undo.canRedo)
  }
}
