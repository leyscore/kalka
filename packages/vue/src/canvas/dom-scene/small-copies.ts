/** Copies made in one frame at most, so a zoom that wants many at once spreads them. */
export const COPIES_A_FRAME = 64

/** How many times wider than it is drawn a copy may be before a smaller one replaces it. */
const WIDEST = 8

/**
 * How much smaller than a picture its copy is, by whole halvings, to be drawn `width` wide: still
 * twice as wide as that, so it holds through a zoom. 1 where a copy would save too little.
 */
export function copyScale(pictureWidth: number, width: number): number {
  if (width <= 0) return 1
  return 2 ** -Math.max(0, Math.floor(Math.log2(pictureWidth / (width * 2))))
}

/**
 * Small copies of the artboards' pictures, for a view that shows a whole large page: hundreds of
 * artboards a few pixels wide, each drawn from a picture hundreds of times that size on every
 * frame of a pan, took longer than the frame has.
 */
export class SmallCopies {
  private readonly copies = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>()
  private left = 0

  startFrame(): void {
    this.left = COPIES_A_FRAME
  }

  /** What to draw `picture` from, `width` device pixels wide: a small copy of it, or itself. */
  of(picture: HTMLCanvasElement, width: number): HTMLCanvasElement {
    const scale = copyScale(picture.width, width)
    if (scale === 1) return picture
    const copy = this.copies.get(picture)
    if (copy && copy.width >= width && copy.width <= width * WIDEST) return copy
    if (this.left === 0) return picture
    const made = shrink(picture, scale)
    if (!made) return picture
    this.left--
    this.copies.set(picture, made)
    return made
  }
}

function shrink(picture: HTMLCanvasElement, scale: number): HTMLCanvasElement | null {
  const copy = picture.ownerDocument.createElement('canvas')
  copy.width = Math.max(1, Math.round(picture.width * scale))
  copy.height = Math.max(1, Math.round(picture.height * scale))
  const context = copy.getContext('2d')
  if (!context) return null
  // Averages the pixels it leaves out, which the default skips.
  context.imageSmoothingQuality = 'medium'
  context.drawImage(picture, 0, 0, copy.width, copy.height)
  return copy
}
