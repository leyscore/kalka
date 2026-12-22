import type { Size } from '@kalka/scene-graph/primitives'

/** The longest edge images are sent to a model at, in pixels. */
export const IMAGE_ATTACHMENT_MAX_EDGE = 1280

/** How much to shrink a picture to fit in a square, never enlarging it; 0 when it is empty. */
export function shrinkingScale(size: Size, edge = IMAGE_ATTACHMENT_MAX_EDGE): number {
  const longest = Math.max(size.width, size.height)
  return longest > 0 ? Math.min(edge / longest, 1) : 0
}
