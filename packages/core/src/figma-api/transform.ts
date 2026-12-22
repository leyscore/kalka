import {
  getNodeLocalMatrix,
  getParentToContainerMatrix,
  localTransformFromWorld,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import Matrix, { type Mat3 } from '@kalka/scene-graph/matrix'

import { figmaRotation } from '#core/geometry/figma'

/**
 * A layer's transform into its container, which Figma's plugin API reports as `relativeTransform`
 * and reads `x`, `y`, and `rotation` from. Groups and booleans set no space of their own, so the
 * container is the nearest ancestor that is neither.
 */
export const containerTransform = (node: SceneNode, scene: SceneGraph): Mat3 =>
  Matrix.multiply(getParentToContainerMatrix(node, scene), getNodeLocalMatrix(node))

/** Places a layer where its transform into its container is `matrix`; scale and skew drop. */
export function setContainerTransform(scene: SceneGraph, node: SceneNode, matrix: Mat3): void {
  const { invert, identity, multiply } = Matrix
  const intoParent = invert(getParentToContainerMatrix(node, scene)) ?? identity()
  const place = localTransformFromWorld(node, multiply(intoParent, matrix), identity())
  if (place) scene.updateNode(node.id, place)
}

/**
 * `matrix` turned to Figma's rotation `degrees` about its origin, the node's top-left corner, as
 * Figma's plugin API turns a node; its flip and position stay.
 */
export function withFigmaRotation(matrix: Mat3, degrees: number): Mat3 {
  const [a, b, x, c, d, y] = matrix
  const { multiply, rotated } = Matrix
  const turn = rotated(((figmaRotation(matrix) - degrees) * Math.PI) / 180)
  return withOrigin(multiply(turn, [a, b, 0, c, d, 0, 0, 0, 1]), x, y)
}

/** `matrix` moved so its origin is at `x`, `y`. */
export function withOrigin([a, b, , c, d]: Mat3, x: number, y: number): Mat3 {
  return [a, b, x, c, d, y, 0, 0, 1]
}
