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
 * Where a layer is, for scripts: from its own axes to those of the first frame or page around it.
 * Groups and booleans in between do not count.
 */
export const containerTransform = (node: SceneNode, scene: SceneGraph): Mat3 =>
  Matrix.multiply(getParentToContainerMatrix(node, scene), getNodeLocalMatrix(node))

/**
 * The reverse of `containerTransform`: moves a layer there. A layer can turn and flip only, so any
 * scale or skew is lost.
 */
export function setContainerTransform(scene: SceneGraph, node: SceneNode, matrix: Mat3): void {
  const { invert, identity, multiply } = Matrix
  const intoParent = invert(getParentToContainerMatrix(node, scene)) ?? identity()
  const place = localTransformFromWorld(node, multiply(intoParent, matrix), identity())
  if (place) scene.updateNode(node.id, place)
}

/**
 * Gives a transform the rotation `degrees`, counted as Figma counts it. The top-left corner does
 * not move, and a flipped layer stays flipped.
 */
export function withFigmaRotation(matrix: Mat3, degrees: number): Mat3 {
  const [a, b, x, c, d, y] = matrix
  const { multiply, rotated } = Matrix
  const turn = rotated(((figmaRotation(matrix) - degrees) * Math.PI) / 180)
  return withOrigin(multiply(turn, [a, b, 0, c, d, 0, 0, 0, 1]), x, y)
}

/** The same transform with the corner at another point. */
export function withOrigin([a, b, , c, d]: Mat3, x: number, y: number): Mat3 {
  return [a, b, x, c, d, y, 0, 0, 1]
}
