import type { SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedBoundsInParent } from '@kalka/scene-graph/coordinate'

import {
  flowOrder,
  inferredCounterAlign,
  inferredFlow,
  inferredSpacing
} from '#core/editor/layout-inference'
import { drawingHolding } from '#core/editor/page-elements/drawings'
import type { EditorContext } from '#core/editor/types'
import { computeLayout } from '#core/layout'

import { enclose, recordWrap, wrapSpot } from './container-wrap'

/**
 * Wraps sibling layers in an auto layout frame that hugs them. As Figma does, it reads how they
 * are already laid out: a row or a column, their gap, alignment and order along the flow.
 * Returns the frame, or null when they are not siblings.
 */
export function wrapInAutoLayout(ctx: EditorContext, layers: SceneNode[]): string | null {
  const spot = wrapSpot(ctx, layers)
  if (!spot || drawingHolding(ctx.graph, spot.parentId)) return null
  const boxes = layers.map((layer) =>
    getAxisAlignedBoundsInParent([layer], spot.parentId, ctx.graph)
  )
  const flow = inferredFlow(boxes)
  const inFlow = flowOrder(boxes, flow).map((index) => layers[index].id)
  const layout: Partial<SceneNode> = {
    layoutMode: flow,
    itemSpacing: inferredSpacing(boxes, flow),
    counterAxisAlign: inferredCounterAlign(boxes, flow),
    primaryAxisAlign: 'MIN',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  }
  return recordWrap(ctx, 'Wrap in auto layout', layers, (removed) => {
    const present = inFlow.flatMap((id) => ctx.graph.getNode(id) ?? [])
    const frame = enclose(ctx.graph, 'FRAME', present, spot, removed ?? layout)
    computeLayout(ctx.graph, frame.id)
    ctx.runLayoutForNode(frame.id)
    return frame
  })
}
