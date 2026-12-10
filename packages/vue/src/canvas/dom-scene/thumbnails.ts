/**
 * Pixels a thumbnail holds at most: about 181 by 181, 128 KiB. Every artboard keeps one while it
 * is on the page, so none draws as an empty box while its snapshot or iframe is on its way.
 * They stay in memory: a snapshot draws HTML through an SVG `foreignObject`, which taints what it
 * is drawn into, so its pixels cannot be read back to be kept on disk.
 */
export const THUMBNAIL_MAX_PIXELS = 32_768

/** Device pixels per canvas unit a thumbnail of a box takes: its budget, never past 1. */
export function thumbnailScale(box: { width: number; height: number }): number {
  const area = box.width * box.height
  if (area <= 0) return 1
  return Math.min(1, Math.sqrt(THUMBNAIL_MAX_PIXELS / area))
}

/** An artboard's thumbnail as the canvas holds it. */
export interface ArtboardThumbnail {
  /** The artboard's version it was taken at. */
  version: number
  /** Device pixels per canvas unit. */
  scale: number
  bitmap: ImageBitmap
}
