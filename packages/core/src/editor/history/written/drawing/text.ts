import type { SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

/** How much of a text's width comes before the point it is placed by. */
const BEFORE: Readonly<Record<string, number>> = { CENTER: 0.5, RIGHT: 1 }

/**
 * The point an SVG places a text by, in its layer: on the baseline, a font size below the top,
 * at the start, the middle or the end of its words.
 */
export const anchorOf = (node: SceneNode): Vector => ({
  x: node.width * (BEFORE[node.textAlignHorizontal] ?? 0),
  y: node.fontSize
})

/** Where a text whose words or type changed goes, for the point it is placed by to stay. */
export function heldPlace(was: SceneNode, now: SceneNode): Vector {
  const point = (node: SceneNode) =>
    Matrix.mapPoint(getWorldMatrix(node, { getNode: () => undefined }), anchorOf(node))
  const [from, to] = [point(was), point(now)]
  return { x: now.x + from.x - to.x, y: now.y + from.y - to.y }
}
