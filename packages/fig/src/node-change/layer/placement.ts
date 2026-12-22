import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'
import { degToRad } from '@kalka/scene-graph/geometry'

const DEGREES_PER_RADIAN = 180 / Math.PI

/** The size of a record that sets none, on each axis. */
const UNSET_SIZE = 100

export function savedSize(nc: NodeChange): Pick<SceneNode, 'width' | 'height'> {
  return { width: nc.size?.x ?? UNSET_SIZE, height: nc.size?.y ?? UNSET_SIZE }
}

/**
 * Splits Figma's matrix into the place, turn and mirroring a layer keeps, which draw the same
 * matrix again. A layer mirrors and turns about its center, so its place is where its corner was
 * before both; a line turns about its start instead. A mirrored matrix has its first row negated,
 * so its angle comes from the second one: read as a plain turn, it would be half a turn off.
 */
export function placementFields(
  nc: NodeChange
): Pick<SceneNode, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'flipX' | 'flipY'> {
  const { width, height } = savedSize(nc)
  const matrix = nc.transform
  if (!matrix) return { x: 0, y: 0, width, height, rotation: 0, flipX: false, flipY: false }

  const { m00, m01, m02, m10, m11, m12 } = matrix
  const flipX = m00 * m11 - m01 * m10 < 0
  const rotation = Math.atan2(m10, flipX ? m11 : m00) * DEGREES_PER_RADIAN
  const turned = { width, height, rotation, flipX, flipY: false }
  if (nc.type === 'LINE') return { x: m02 - (flipX ? width : 0), y: m12, ...turned }

  const cos = Math.cos(degToRad(rotation))
  const sin = Math.sin(degToRad(rotation))
  const mirror = flipX ? -1 : 1
  const halfWidth = width / 2
  const halfHeight = height / 2
  return {
    x: m02 - halfWidth + mirror * cos * halfWidth - mirror * sin * halfHeight,
    y: m12 - halfHeight + sin * halfWidth + cos * halfHeight,
    ...turned
  }
}

/** The radius of each corner, which is the layer's own where the record sets none for it. */
export function cornerFields(nc: NodeChange) {
  const { cornerRadius = 0 } = nc
  return {
    cornerRadius,
    cornerSmoothing: nc.cornerSmoothing ?? 0,
    independentCorners: nc.rectangleCornerRadiiIndependent ?? false,
    topLeftRadius: nc.rectangleTopLeftCornerRadius ?? cornerRadius,
    topRightRadius: nc.rectangleTopRightCornerRadius ?? cornerRadius,
    bottomLeftRadius: nc.rectangleBottomLeftCornerRadius ?? cornerRadius,
    bottomRightRadius: nc.rectangleBottomRightCornerRadius ?? cornerRadius
  } satisfies Partial<SceneNode>
}

/** Figma saves no limit as a minimum of zero or an infinite maximum. A maximum of zero is one. */
export function sizeLimitFields({ minSize, maxSize }: NodeChange) {
  const atLeast = (size: number | undefined) =>
    size !== undefined && Number.isFinite(size) && size > 0 ? size : null
  const atMost = (size: number | undefined) =>
    size !== undefined && Number.isFinite(size) && size >= 0 ? size : null
  return {
    minWidth: atLeast(minSize?.value?.x),
    minHeight: atLeast(minSize?.value?.y),
    maxWidth: atMost(maxSize?.value?.x),
    maxHeight: atMost(maxSize?.value?.y)
  } satisfies Partial<SceneNode>
}
