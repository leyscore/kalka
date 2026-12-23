import { getNodeLocalMatrix } from './coordinate'
import { Extent } from './geometry'
import Matrix, { type Mat3 } from './matrix'
import type { Slant } from './model/layer'
import type { Rect, Size, Vector } from './primitives'
import type { SceneNode } from './types'

const UPRIGHT: Slant = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 }
]

/** Where a square of one unit lands in a layer of this size, when `place` slants it in there. */
export function slantOf(place: Mat3, { width, height }: Size): Slant {
  const share = Matrix.multiply(Matrix.scaled(1 / (width || 1), 1 / (height || 1)), place)
  const at = (corner: Vector) => Matrix.mapPoint(share, corner)
  return [at(UPRIGHT[0]), at(UPRIGHT[1]), at(UPRIGHT[2]), at(UPRIGHT[3])]
}

/** The corners of what a layer draws, in the layer's own coordinates. */
export function slantedCorners({ slant, width, height }: SceneNode): Vector[] {
  return (slant ?? UPRIGHT).map(({ x, y }) => ({ x: x * width, y: y * height }))
}

/** The smallest box with the axes of `axes` around points, as where a square of one unit lands. */
export function slantedBox(axes: Mat3, points: readonly Vector[]): Mat3 | null {
  const undo = Matrix.invert(axes)
  if (!undo) return null
  const extent = new Extent()
  for (const point of points) {
    const { x, y } = Matrix.mapPoint(undo, point)
    extent.addPoint(x, y)
  }
  const { x, y, width, height } = extent.toRect()
  return Matrix.multiply(axes, Matrix.translated(x, y), Matrix.scaled(width, height))
}

/** The corners of what the layers in a group draw, in the group's own coordinates. */
export const cornersIn = (children: readonly SceneNode[]): Vector[] =>
  children.flatMap((child) => {
    const place = getNodeLocalMatrix(child)
    return slantedCorners(child).map((corner) => Matrix.mapPoint(place, corner))
  })

/** The slant of a group around its layers, once its box is `box` in its own coordinates. */
export function slantAround(
  group: SceneNode,
  children: readonly SceneNode[],
  box: Rect
): Slant | null {
  const [from, right, , down] = slantedCorners(group)
  const axes = [right.x - from.x, down.x - from.x, 0, right.y - from.y, down.y - from.y, 0, 0, 0, 1]
  const around = slantedBox(axes, cornersIn(children))
  return around && slantOf(Matrix.multiply(Matrix.translated(-box.x, -box.y), around), box)
}
