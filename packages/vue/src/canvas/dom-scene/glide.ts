import type { ViewportTransform } from '@kalka/core/geometry'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

/** How far past each edge of the screen a surface draws, in CSS pixels. */
export const GLIDE_MARGIN = 256

/**
 * How far a drawing may be stretched, or shrunk, before it is drawn again. Under this its pixels
 * look the same in motion, and it is drawn anew as soon as the view rests.
 */
export const GLIDE_STRETCH = 1.2

/** Where a drawing made for one view lies on screen in another: moved, then scaled from its corner. */
export interface Glide {
  x: number
  y: number
  scale: number
}

type View = ViewportTransform & Size

/**
 * How to show what was drawn for `drawn`, {@link GLIDE_MARGIN} past each edge of its screen, in
 * `view` without drawing it again. Null when it cannot: it would look stretched, or part of
 * `content`, what there is to see in canvas units, would come on screen that it does not hold.
 */
export function glide(drawn: View, view: View, content: Rect | null): Glide | null {
  if (drawn.width !== view.width || drawn.height !== view.height) return null
  const scale = view.zoom / drawn.zoom
  if (!(scale <= GLIDE_STRETCH && scale >= 1 / GLIDE_STRETCH)) return null
  const x = view.panX - (drawn.panX + GLIDE_MARGIN) * scale
  const y = view.panY - (drawn.panY + GLIDE_MARGIN) * scale
  if (content) {
    const left = Math.max(0, view.panX + content.x * view.zoom)
    const top = Math.max(0, view.panY + content.y * view.zoom)
    const right = Math.min(view.width, view.panX + (content.x + content.width) * view.zoom)
    const bottom = Math.min(view.height, view.panY + (content.y + content.height) * view.zoom)
    const held =
      left >= x &&
      top >= y &&
      right <= x + (drawn.width + 2 * GLIDE_MARGIN) * scale &&
      bottom <= y + (drawn.height + 2 * GLIDE_MARGIN) * scale
    if (left < right && top < bottom && !held) return null
  }
  return { x, y, scale }
}
