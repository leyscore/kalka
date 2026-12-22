import { box, stacked } from '#core-tests/helpers/sketch'

import { installLayoutEngine } from '@kalka/core/layout'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/**
 * Lays nothing out until the returned function is called: layers keep the geometry they have,
 * as they do without a browser. For tests of what happens before layout, such as text sizing
 * itself from a text measurer, which the browser would otherwise measure again.
 */
export function keepStoredLayout(): () => void {
  return installLayoutEngine({ layout: () => true })
}

type Fields = Partial<SceneNode>

/** Adds a row of a fixed size. */
export const autoFrame = (graph: SceneGraph, parentId: string, fields: Fields = {}): SceneNode =>
  graph.createNode('FRAME', parentId, {
    ...stacked('HORIZONTAL', 'FIXED', 'FIXED'),
    ...box(0, 0, 400, 200),
    ...fields
  })

export function rect(
  graph: SceneGraph,
  parentId: string,
  w = 50,
  h = 50,
  overrides: Partial<SceneNode> = {}
): SceneNode {
  return graph.createNode('RECTANGLE', parentId, {
    name: 'Rect',
    width: w,
    height: h,
    ...overrides
  })
}
