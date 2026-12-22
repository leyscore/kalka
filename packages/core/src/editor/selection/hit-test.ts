import type { SceneNode } from '@kalka/scene-graph'

import { LAYER_HIT_PAD } from '#core/constants'
import type { EditorContext } from '#core/editor/types'

export function createSelectionHitTestActions(
  ctx: EditorContext,
  select: (ids: string[], additive?: boolean) => void,
  clearSelection: () => void
) {
  function hitTestAtPoint(cx: number, cy: number, deep = false): SceneNode | null {
    const pad = LAYER_HIT_PAD / ctx.state.zoom
    const scopeId = ctx.state.enteredContainerId
    if (scopeId && !ctx.graph.getNode(scopeId)) ctx.state.enteredContainerId = null
    const scope = ctx.state.enteredContainerId ?? ctx.state.currentPageId
    return deep
      ? ctx.graph.hitTestDeep({ x: cx, y: cy }, { scopeId: scope, pad, skipLocked: true })
      : ctx.graph.hitTestSelectable({ x: cx, y: cy }, ctx.state.selectedIds, {
          scopeId: scope,
          pad
        })
  }

  /**
   * Selects what a right-click is over, as Figma does: the layer a click would select, or else the
   * frame or section whose empty area is under the point, which a click leaves for a marquee.
   */
  function selectAtPoint(cx: number, cy: number) {
    // A click passes through locked layers, but one picked in the layers panel keeps its menu.
    const lockedUnderPoint = [...ctx.state.selectedIds].some(
      (id) =>
        ctx.graph.closest(id, (node) => node.locked) &&
        ctx.graph.isPointInNode(id, { x: cx, y: cy })
    )
    if (lockedUnderPoint) return
    const scopeId = ctx.state.enteredContainerId ?? ctx.state.currentPageId
    const hit = hitTestAtPoint(cx, cy) ?? ctx.graph.hitTestOpenContainer({ x: cx, y: cy }, scopeId)
    if (hit) {
      if (!ctx.state.selectedIds.has(hit.id)) select([hit.id])
    } else {
      clearSelection()
    }
  }

  return { hitTestAtPoint, selectAtPoint }
}
