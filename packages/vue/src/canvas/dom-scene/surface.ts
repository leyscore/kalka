import type { ArtboardFrameBox } from './frame'
import type { ArtboardSlot } from './slot'
import type { ProjectorView } from './slots'
import { SmallCopies } from './small-copies'

type Box = Pick<ArtboardFrameBox, 'x' | 'y' | 'width' | 'height'>

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * Which artboards the page's own elements must draw, given in stacking order. The surface lies
 * under every element, so an artboard above a live one, or above another left to the page, is
 * left to it too where they overlap, and so is any above `coveredFrom`, the lowest place in the
 * stacking order something else draws at. Null when the page blends artboards together, which
 * needs them all as elements.
 */
export function artboardsLeftToPage<Slot extends Pick<ArtboardSlot, 'box' | 'picture'>>(
  ordered: readonly (Slot & Pick<ArtboardSlot, 'blended' | 'order'>)[],
  coveredFrom = Infinity
): Set<Slot> | null {
  const left = new Set<Slot>()
  const boxes: Box[] = []
  for (const slot of ordered) {
    const { box } = slot
    if (slot.blended) return null
    if (!box) continue
    if (slot.picture) {
      const covers = slot.order > coveredFrom || boxes.some((other) => overlap(other, box))
      if (!covers) continue
      left.add(slot)
    }
    boxes.push(box)
  }
  return left
}

/** Where a box lies on screen, in device pixels; on whole ones when `snapped`. */
function onScreen(box: Box, view: ProjectorView, snapped: boolean): Box {
  const scale = view.zoom * view.pixelRatio
  const round = snapped ? Math.round : (value: number) => value
  const x = round(view.panX * view.pixelRatio + box.x * scale)
  const y = round(view.panY * view.pixelRatio + box.y * scale)
  return {
    x,
    y,
    width: round(view.panX * view.pixelRatio + (box.x + box.width) * scale) - x,
    height: round(view.panY * view.pixelRatio + (box.y + box.height) * scale) - y
  }
}

/**
 * Draws the artboards that rest, those without a live document, on one canvas the size of the
 * screen, under the live ones. The browser composes one layer instead of one for each artboard:
 * a pan, a zoom or a move draws their pictures at new places, whatever the page holds. A 2D
 * canvas, since a picture taken in the page taints what it is drawn into, which WebGL refuses.
 *
 * Without a context to draw with, or once the graphics card takes it back, every artboard is
 * drawn by its own element again.
 */
export class RestingSurface {
  private readonly canvas: HTMLCanvasElement
  private readonly context: CanvasRenderingContext2D | null
  private readonly copies = new SmallCopies()
  private stale = true
  /** The view last drawn. */
  private drawn = ''
  /** The lowest place in the stacking order something else than an artboard draws at. */
  private coveredFrom = Infinity

  constructor(
    world: HTMLElement,
    private readonly redraw: () => void
  ) {
    this.canvas = world.ownerDocument.createElement('canvas')
    this.canvas.dataset.kalkaSurface = ''
    this.canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none'
    this.context = this.canvas.getContext('2d')
    for (const event of ['contextlost', 'contextrestored'])
      this.canvas.addEventListener(event, () => this.invalidate())
    world.before(this.canvas)
  }

  /** Something it draws changed: it is drawn again on the next frame. */
  invalidate(): void {
    if (this.stale) return
    this.stale = true
    this.redraw()
  }

  /** Leaves the artboards above `order` to the page, where a preview draws under them. */
  coverFrom(order: number): void {
    if (this.coveredFrom === order) return
    this.coveredFrom = order
    this.invalidate()
  }

  /** Draws the resting artboards as `view` shows them, if anything changed since. */
  draw(slots: Iterable<ArtboardSlot>, view: ProjectorView): void {
    const { panX, panY, zoom, width, height, pixelRatio, resting } = view
    const key = [panX, panY, zoom, width, height, pixelRatio, resting].join(',')
    if (!this.stale && key === this.drawn) return
    this.drawn = key
    // Held while artboards change hands, which this frame already draws.
    this.stale = true
    const ordered = [...slots].sort((a, b) => a.order - b.order)
    const { context } = this
    const left =
      context && !context.isContextLost() ? artboardsLeftToPage(ordered, this.coveredFrom) : null
    for (const slot of ordered) slot.drawOnSurface(left !== null && !left.has(slot))
    this.stale = false
    if (!context) return

    this.resize(Math.round(width * pixelRatio), Math.round(height * pixelRatio), pixelRatio)
    context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (!left) return
    // As the browser stretches an element's pixels.
    context.imageSmoothingQuality = 'low'
    this.copies.startFrame()
    const screen = { x: 0, y: 0, width: this.canvas.width, height: this.canvas.height }
    for (const slot of ordered) {
      if (!slot.box || !slot.picture || slot.replaced || left.has(slot)) continue
      // At rest on whole pixels, where a picture taken for this zoom is copied as it is; while
      // the view moves, that would make artboards tremble.
      const place = onScreen(slot.box, view, resting)
      if (overlap(place, screen)) this.drawPicture(context, slot, place, zoom * pixelRatio)
    }
  }

  destroy(): void {
    this.canvas.remove()
    this.canvas.width = 0
    this.canvas.height = 0
  }

  private drawPicture(
    context: CanvasRenderingContext2D,
    { box, picture }: ArtboardSlot,
    place: Box,
    scale: number
  ): void {
    if (!box || !picture) return
    if (picture.source) {
      const source = this.copies.of(picture.source, place.width)
      context.drawImage(source, place.x, place.y, place.width, place.height)
      return
    }
    // A placeholder covers the layer's own box, inside what it draws past it.
    const { ink } = box
    context.fillStyle = picture.fill
    context.beginPath()
    context.roundRect(
      place.x + ink.left * scale,
      place.y + ink.top * scale,
      Math.max(0, place.width - (ink.left + ink.right) * scale),
      Math.max(0, place.height - (ink.top + ink.bottom) * scale),
      picture.radii.map((radius) => radius * scale)
    )
    context.fill()
  }

  private resize(width: number, height: number, pixelRatio: number): void {
    if (this.canvas.width === width && this.canvas.height === height) return
    this.canvas.width = width
    this.canvas.height = height
    this.canvas.style.width = `${width / pixelRatio}px`
    this.canvas.style.height = `${height / pixelRatio}px`
  }
}
