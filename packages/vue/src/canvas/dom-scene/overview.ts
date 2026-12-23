import type { Rect } from '@kalka/scene-graph/primitives'

/** What an overview reads of an artboard: where it lies and the thumbnail that draws it. */
export interface OverviewArtboard {
  box: Rect | null
  /** Counts the changes to its layers, which a thumbnail follows. */
  content: number
  thumbnail: { content: number; canvas: CanvasImageSource } | null
}

/** One picture of every artboard of a page. */
export interface OverviewPicture {
  /** What the picture covers, in canvas units. */
  bounds: Rect
  canvas: OffscreenCanvas
}

/** A page's overview, as an open document first shows it. */
export interface ArtboardOverview extends OverviewPicture {
  /** The key of each artboard's display list, by artboard, for those that have one. */
  lists: ReadonlyMap<string, string>
}

/**
 * Draws every artboard's thumbnail where the artboard lies, in one picture of at most
 * `maxPixels`. Null until each artboard has a thumbnail of what it draws now, and for a page
 * without artboards.
 */
export function composeOverview(
  artboards: Iterable<OverviewArtboard>,
  maxPixels: number
): OverviewPicture | null {
  const drawn: { box: Rect; picture: CanvasImageSource }[] = []
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const { box, content, thumbnail } of artboards) {
    if (!box || thumbnail?.content !== content) return null
    drawn.push({ box, picture: thumbnail.canvas })
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  const width = right - left
  const height = bottom - top
  if (drawn.length === 0 || !(width > 0) || !(height > 0)) return null
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)))
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale))
  )
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  for (const { box, picture } of drawn) {
    context.drawImage(
      picture,
      (box.x - left) * scale,
      (box.y - top) * scale,
      box.width * scale,
      box.height * scale
    )
  }
  return { bounds: { x: left, y: top, width, height }, canvas }
}
