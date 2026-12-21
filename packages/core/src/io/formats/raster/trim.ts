import type { Rect, Size } from '@kalka/scene-graph/primitives'

/** Edges this thin are left alone: an antialiased edge fades out over about a pixel. */
const MIN_TRIMMED_EDGE = 2

/**
 * The part of an image left once its transparent edges are cut off, or the whole image when it
 * is empty or has no edge worth cutting. Rows are searched from the outside in and stop at the
 * first drawn pixel, so an image drawn to its edges costs next to nothing.
 */
export function trimmedArea(rgba: Uint8Array, { width, height }: Size): Rect {
  const whole = { x: 0, y: 0, width, height }
  const alphaAt = (x: number, y: number) => rgba[(y * width + x) * 4 + 3]

  /** How many pixels of a row are clear before its first drawn one, looking at `limit` at most. */
  const clearBefore = (y: number, limit: number) => {
    let x = 0
    while (x < limit && alphaAt(x, y) === 0) x++
    return x
  }
  const clearAfter = (y: number, limit: number) => {
    let count = 0
    while (count < limit && alphaAt(width - 1 - count, y) === 0) count++
    return count
  }

  let top = 0
  while (top < height && clearBefore(top, width) === width) top++
  if (top === height) return whole
  let bottom = 0
  while (clearBefore(height - 1 - bottom, width) === width) bottom++
  let left = width
  let right = width
  for (let y = top; y < height - bottom; y++) {
    left = clearBefore(y, left)
    right = clearAfter(y, right)
  }
  if (Math.max(top, right, bottom, left) < MIN_TRIMMED_EDGE) return whole
  return { x: left, y: top, width: width - left - right, height: height - top - bottom }
}
