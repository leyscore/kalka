import type { SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedBoundsInParent } from '@kalka/scene-graph/coordinate'

import { getNodeEditCapability } from '#core/editor/capabilities'
import { bringBack, removeLayers } from '#core/editor/clipboard/history'
import { snapshotSubtree } from '#core/editor/history/subtree'
import { outermost, selectedLayers } from '#core/editor/structure/selection'
import type { EditorContext } from '#core/editor/types'

/** The selected layers a paste may replace. */
export const replaceableSelection = (ctx: EditorContext): SceneNode[] =>
  outermost(
    selectedLayers(ctx).filter(
      ({ id, locked }) => !locked && getNodeEditCapability(ctx.graph, id).editable
    )
  )

/**
 * Moves the pasted layers so their box starts where the replaced ones' did, as Figma does, in the
 * axes of the parent they went into, so a turned or flipped frame keeps them in that place.
 */
function alignWith(ctx: EditorContext, pasted: readonly SceneNode[], replaced: SceneNode[]) {
  const parentId = pasted.at(0)?.parentId ?? ctx.state.currentPageId
  const from = getAxisAlignedBoundsInParent([...pasted], parentId, ctx.graph)
  const to = getAxisAlignedBoundsInParent(replaced, parentId, ctx.graph)
  for (const { id, x, y } of pasted)
    ctx.graph.updateNode(id, { x: x + to.x - from.x, y: y + to.y - from.y })
}

/**
 * Puts pasted layers in the place of others, from that of the first in the stack, and returns how
 * their undo step takes the others away and brings them back.
 */
export function replaceLayers(
  ctx: EditorContext,
  created: readonly string[],
  targets: readonly SceneNode[]
) {
  const { graph } = ctx
  const removed = targets.map(({ id, parentId }) => {
    const parent = parentId ?? ctx.state.currentPageId
    const index = graph.getNode(parent)?.childIds.indexOf(id) ?? 0
    return { id, parentId: parent, index, copies: snapshotSubtree(graph, id) }
  })
  const [first] = removed
  const stack = () =>
    created.forEach((id, position) => {
      // One that could not go into this parent, such as an instance of a component the parent is
      // inside, stays in the ancestor it went to.
      if (graph.getNode(id)?.parentId === first.parentId)
        graph.reorderChild(id, first.parentId, first.index + position)
    })

  const pasted = created.flatMap((id) => graph.getNode(id) ?? [])
  alignWith(ctx, pasted, [...targets])
  stack()
  removeLayers(graph, removed)
  return {
    remove: () => {
      removeLayers(graph, removed)
      stack()
    },
    restore: () => bringBack(graph, removed)
  }
}
