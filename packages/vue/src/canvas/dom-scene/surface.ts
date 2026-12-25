import type { ArtboardFrameBox } from './frame'
import type { ArtboardSlot } from './slot'
import type { ProjectorView } from './slots'
import { SmallCopies } from './small-copies'

type Box = Pick<ArtboardFrameBox, 'x' | 'y' | 'width' | 'height'>

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

type Stacked = Pick<ArtboardSlot, 'box' | 'picture' | 'blended' | 'order'>

/** Canvases artboards are drawn on at most, each the size of the screen. */
const SHEETS = 4

/** Resting artboards drawn on one canvas, back to front. */
export interface Sheet<Slot> {
  /** Where the canvas lies in the stacking order; null under every artboard. */
  order: number | null
  slots: Slot[]
}

/** What draws the artboards that rest: the canvases, and the page for those left to it. */
export interface Sheets<Slot> {
  sheets: Sheet<Slot>[]
  left: Set<Slot>
}

/**
 * Shares the resting artboards out between canvases, given in stacking order. All go on one under
 * the page's elements, until one covers a live artboard: from there on they go on another canvas,
 * just above the live ones so far. A page over a large background that is live would otherwise be
 * drawn by an element for each artboard. Past {@link SHEETS} canvases, an artboard that covers what
 * the page draws is left to the page too, and so is any above `coveredFrom`, the lowest place in
 * the stacking order something else draws at. Null when the page blends artboards together, which
 * needs them all as elements.
 */
export function sheetsOf<Slot extends Stacked>(
  ordered: readonly Slot[],
  coveredFrom = Infinity
): Sheets<Slot> | null {
  const left = new Set<Slot>()
  let sheet: Sheet<Slot> = { order: null, slots: [] }
  const sheets = [sheet]
  /** What the page draws above the last canvas. */
  let above: Box[] = []
  let highest = 0
  for (const slot of ordered) {
    const { box, order } = slot
    if (slot.blended) return null
    if (!box) continue
    if (slot.picture && order <= coveredFrom) {
      if (!above.some((other) => overlap(other, box))) {
        sheet.slots.push(slot)
        continue
      }
      if (sheets.length < SHEETS) {
        // Artboards take every other place, which leaves one for a canvas above each.
        sheet = { order: highest + 1, slots: [slot] }
        sheets.push(sheet)
        above = []
        continue
      }
    }
    if (slot.picture) left.add(slot)
    above.push(box)
    highest = order
  }
  return { sheets, left }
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

/** A canvas the size of the screen, kept there wherever the world around it goes. */
class SheetCanvas {
  readonly element: HTMLCanvasElement
  readonly context: CanvasRenderingContext2D | null

  constructor(document: Document, changed: () => void) {
    this.element = document.createElement('canvas')
    this.element.dataset.kalkaSurface = ''
    this.element.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none'
    this.context = this.element.getContext('2d')
    for (const event of ['contextlost', 'contextrestored'])
      this.element.addEventListener(event, changed)
  }

  get lost(): boolean {
    return !this.context || this.context.isContextLost()
  }

  clear(width: number, height: number, pixelRatio: number): void {
    const { element } = this
    if (element.width !== width || element.height !== height) {
      element.width = width
      element.height = height
      element.style.width = `${width / pixelRatio}px`
      element.style.height = `${height / pixelRatio}px`
    }
    this.context?.clearRect(0, 0, width, height)
  }

  /** Lies in the world at `order` of its stacking order, undoing where the view takes the world. */
  lieIn({ panX, panY, zoom }: ProjectorView, order: number): void {
    const { style } = this.element
    style.transformOrigin = '0 0'
    style.transform = `scale(${1 / zoom}) translate(${-panX}px, ${-panY}px)`
    if (style.zIndex !== String(order)) style.zIndex = String(order)
  }

  /** Lets its pixels go. */
  empty(): void {
    if (this.element.width === 0) return
    this.element.width = 0
    this.element.height = 0
    this.element.style.width = '0'
    this.element.style.height = '0'
  }
}

/**
 * Draws the artboards that rest, those without a live document, on a canvas the size of the
 * screen under the live ones, and on a few more between them where one covers a live one
 * ({@link sheetsOf}). The browser composes a few layers instead of one for each artboard: a pan, a
 * zoom or a move draws their pictures at new places, whatever the page holds. 2D canvases, since a
 * picture taken in the page taints what it is drawn into, which WebGL refuses.
 *
 * Without a context to draw with, or once the graphics card takes it back, every artboard is
 * drawn by its own element again.
 */
export class RestingSurface {
  /** The one under the world first, then those in it. */
  private readonly canvases: SheetCanvas[] = []
  private readonly copies = new SmallCopies()
  private stale = true
  /** The view last drawn. */
  private drawn = ''
  /** The lowest place in the stacking order something else than an artboard draws at. */
  private coveredFrom = Infinity

  constructor(
    private readonly world: HTMLElement,
    private readonly redraw: () => void
  ) {
    world.before(this.canvasAt(0).element)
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
    const shared = sheetsOf(ordered, this.coveredFrom)
    for (let index = 1; index < (shared?.sheets.length ?? 0); index++) {
      const { element } = this.canvasAt(index)
      if (!element.parentNode) this.world.append(element)
    }
    const drawn = shared && !this.canvases.some(({ lost }) => lost) ? shared : null
    for (const slot of ordered) slot.drawOnSurface(drawn !== null && !drawn.left.has(slot))
    this.stale = false

    this.copies.startFrame()
    for (const [index, canvas] of this.canvases.entries()) {
      const sheet = drawn?.sheets.at(index)
      if (index > 0 && !sheet) {
        canvas.empty()
        continue
      }
      canvas.clear(Math.round(width * pixelRatio), Math.round(height * pixelRatio), pixelRatio)
      if (sheet && sheet.order !== null) canvas.lieIn(view, sheet.order)
      if (sheet) this.drawSheet(canvas, sheet.slots, view)
    }
  }

  destroy(): void {
    for (const canvas of this.canvases) {
      canvas.element.remove()
      canvas.empty()
    }
  }

  private canvasAt(index: number): SheetCanvas {
    return (this.canvases[index] ??= new SheetCanvas(this.world.ownerDocument, () =>
      this.invalidate()
    ))
  }

  private drawSheet({ context, element }: SheetCanvas, slots: ArtboardSlot[], view: ProjectorView) {
    if (!context) return
    // As the browser stretches an element's pixels.
    context.imageSmoothingQuality = 'low'
    const screen = { x: 0, y: 0, width: element.width, height: element.height }
    for (const slot of slots) {
      if (!slot.box || slot.replaced) continue
      // At rest on whole pixels, where a picture taken for this zoom is copied as it is; while
      // the view moves, that would make artboards tremble.
      const place = onScreen(slot.box, view, view.resting)
      if (overlap(place, screen))
        this.drawPicture(context, slot, place, view.zoom * view.pixelRatio)
    }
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
}
