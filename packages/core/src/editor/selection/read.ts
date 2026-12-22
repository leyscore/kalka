import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

/** The selection as copies, which a panel can hold and compare with the next ones. */
export function createSelectionReadActions(ctx: EditorContext) {
  function getSelectedNodes(): SceneNode[] {
    return [...ctx.state.selectedIds].flatMap((id) => {
      const node = ctx.graph.getNode(id)
      return node ? [{ ...node }] : []
    })
  }

  /** The selected layer, when it is the only one. */
  function getSelectedNode(): SceneNode | undefined {
    return ctx.state.selectedIds.size === 1 ? getSelectedNodes().at(0) : undefined
  }

  const getLayerTree = () => ctx.graph.flattenTree(ctx.state.currentPageId)

  return { getSelectedNodes, getSelectedNode, getLayerTree }
}
