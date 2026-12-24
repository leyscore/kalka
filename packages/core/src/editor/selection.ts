import { difference } from 'es-toolkit/array'

import { createSelectionContainerActions } from './selection/container'
import { createSelectionHitTestActions } from './selection/hit-test'
import { createSelectionMatchingActions } from './selection/matching'
import { createSelectionNavigationActions } from './selection/navigation'
import { createSelectionOverlayActions } from './selection/overlays'
import { createSelectionReadActions } from './selection/read'
import type { EditorContext } from './types'

export function createSelectionActions(ctx: EditorContext) {
  const selectOnly = (ids: Iterable<string>) => ctx.setSelectedIds(new Set(ids))

  /** Whether a layer is inside one of these, at any depth. */
  const isWithin = (id: string, containers: ReadonlySet<string>) => {
    const parentId = ctx.graph.getNode(id)?.parentId
    return !!parentId && !!ctx.graph.closest(parentId, (around) => containers.has(around.id))
  }

  /** A selection with a layer added, or taken off when it is in it already. */
  function toggled(selected: ReadonlySet<string>, id: string): Set<string> {
    const others = [...selected].filter((other) => other !== id)
    if (selected.has(id)) return new Set(others)
    const added = new Set([id])
    const isApart = (other: string) => !isWithin(id, new Set([other])) && !isWithin(other, added)
    return new Set([...others.filter(isApart), id])
  }

  /**
   * A selection never holds a layer and something inside it. Of the two, a plain selection keeps
   * the outer one, and adding to it keeps the one just added.
   */
  function select(ids: string[], additive = false) {
    const chosen = new Set(ids)
    selectOnly(
      additive
        ? ids.reduce(toggled, new Set(ctx.state.selectedIds))
        : ids.filter((id) => !isWithin(id, chosen))
    )
  }

  const clearSelection = () => selectOnly([])

  /** The page's own layers, but not what is in them. */
  const topLevel = () => ctx.graph.getChildren(ctx.state.currentPageId).map(({ id }) => id)

  const selectAll = () => selectOnly(topLevel())

  const selectInverse = () => selectOnly(difference(topLevel(), [...ctx.state.selectedIds]))

  return {
    select,
    clearSelection,
    selectAll,
    selectInverse,
    ...createSelectionOverlayActions(ctx),
    ...createSelectionContainerActions(ctx),
    ...createSelectionReadActions(ctx),
    ...createSelectionNavigationActions(ctx, select),
    ...createSelectionMatchingActions(ctx, select),
    ...createSelectionHitTestActions(ctx, select)
  }
}
