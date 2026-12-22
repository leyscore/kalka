import type { SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedBoundsInParent } from '@kalka/scene-graph/coordinate'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { collectNodePositions } from '#core/editor/history/position'
import type { EditorContext } from '#core/editor/types'

/** Whether `inner` lies within `outer`, edges included. */
const covers = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height

/** Whether a frame or section takes this layer in; sections only go into other sections. */
const takesIn = (container: SceneNode, layer: SceneNode) =>
  layer !== container && !layer.locked && (layer.type !== 'SECTION' || container.type === 'SECTION')

/**
 * Moves the unlocked siblings a frame or section fully covers into it, as Figma does when one is
 * drawn over layers or a section is moved or resized over them. Layers keep their places on the
 * canvas.
 */
export function adoptCoveredLayers(ctx: EditorContext, containerId: string) {
  const { graph } = ctx
  const container = graph.getNode(containerId)
  if (container?.type !== 'SECTION' && container?.type !== 'FRAME') return

  const parentId = container.parentId ?? ctx.state.currentPageId
  const boxOf = (node: SceneNode) => getAxisAlignedBoundsInParent([node], parentId, graph)
  const area = boxOf(container)
  const covered = graph
    .getChildren(parentId)
    .filter((layer) => takesIn(container, layer) && covers(area, boxOf(layer)))
    .map(({ id }) => id)
  if (covered.length === 0) return

  const before = collectNodePositions(ctx, covered)
  for (const id of covered) graph.reparentNode(id, containerId)
  const after = collectNodePositions(ctx, covered)

  const moveTo = (ownerId: string, positions: ReadonlyMap<string, Vector>) => () => {
    for (const [id, position] of positions) {
      ctx.graph.reparentNode(id, ownerId)
      ctx.graph.updateNode(id, position)
    }
  }
  ctx.undo.push({
    label: 'Adopt covered layers',
    forward: moveTo(containerId, after),
    inverse: moveTo(parentId, before)
  })
}
