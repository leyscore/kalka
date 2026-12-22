/** The longest edge images are sent to a model at, in pixels. */
export const IMAGE_ATTACHMENT_MAX_EDGE = 1280

/** How much to shrink a picture so its longest edge fits, never enlarging it; 0 when it is empty. */
export function boundedImageScale(
  width: number,
  height: number,
  maxEdge = IMAGE_ATTACHMENT_MAX_EDGE
): number {
  const longestEdge = Math.max(width, height)
  return longestEdge > 0 ? Math.min(1, maxEdge / longestEdge) : 0
}
