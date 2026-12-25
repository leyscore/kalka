import { computeBounds } from '@kalka/scene-graph/geometry'
import type { Rect } from '@kalka/scene-graph/primitives'

import type { ArtboardFrameBox } from './frame'
import { glide, GLIDE_MARGIN, type Glide } from './glide'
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

/** Whether each canvas and the page have the same artboards to draw, in the same places. */
function isSharedAlike<Slot>(one: Sheets<Slot> | null, other: Sheets<Slot> | null): boolean {
  if (!one || !other) return one === other
  return (
    one.left.size === other.left.size &&
    [...one.left].every((slot) => other.left.has(slot)) &&
    one.sheets.length === other.sheets.length &&
    one.sheets.every(({ order, slots }, index) => {
      const same = other.sheets[index]
      return (
        order === same.order &&
        slots.length === same.slots.length &&
        slots.every((slot, place) => slot === same.slots[place])
      )
    })
  )
}

/**
 * Where a box lies on the surface, in device pixels, its corner {@link GLIDE_MARGIN} before the
 * screen's; on whole ones when `snapped`.
 */
function onSurface(box: Box, view: ProjectorView, snapped: boolean): Box {
  const scale = view.zoom * view.pixelRatio
  const round = snapped ? Math.round : (value: number) => value
  const left = (view.panX + GLIDE_MARGIN) * view.pixelRatio
  const top = (view.panY + GLIDE_MARGIN) * view.pixelRatio
  const x = round(left + box.x * scale)
  const y = round(top + box.y * scale)
  return {
    x,
    y,
    width: round(left + (box.x + box.width) * scale) - x,
    height: round(top + (box.y + box.height) * scale) - y
  }
}

/** Where a canvas lies that shows what was drawn on it for the view on screen. */
const UNMOVED: Glide = { x: -GLIDE_MARGIN, y: -GLIDE_MARGIN, scale: 1 }

/** A canvas that holds the screen and {@link GLIDE_MARGIN} past each of its edges. */
class SheetCanvas {
  readonly element: HTMLCanvasElement
  readonly context: CanvasRenderingContext2D | null
  private transform = ''

  constructor(document: Document, changed: () => void) {
    this.element = document.createElement('canvas')
    this.element.dataset.kalkaSurface = ''
    this.element.style.cssText =
      'position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none'
    this.context = this.element.getContext('2d')
    for (const event of ['contextlost', 'contextrestored'])
      this.element.addEventListener(event, changed)
  }

  get lost(): boolean {
    return !this.context || this.context.isContextLost()
  }

  /** Empties it, at the size it takes to draw `view`. */
  clear({ width, height, pixelRatio }: ProjectorView): void {
    const { element } = this
    const across = Math.round((width + 2 * GLIDE_MARGIN) * pixelRatio)
    const down = Math.round((height + 2 * GLIDE_MARGIN) * pixelRatio)
    if (element.width !== across || element.height !== down) {
      element.width = across
      element.height = down
      element.style.width = `${across / pixelRatio}px`
      element.style.height = `${down / pixelRatio}px`
    }
    this.context?.clearRect(0, 0, across, down)
  }

  moveTo({ x, y, scale }: Glide): void {
    this.setTransform(`translate(${x}px, ${y}px) scale(${scale})`)
  }

  /**
   * Lies in the world at `order` of its stacking order, undoing where the view takes the world.
   * As the view moves on, the world takes it along.
   */
  lieIn({ panX, panY, zoom }: ProjectorView, order: number): void {
    const { style } = this.element
    const [x, y] = [-panX - GLIDE_MARGIN, -panY - GLIDE_MARGIN]
    this.setTransform(`scale(${1 / zoom}) translate(${x}px, ${y}px)`)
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

  private setTransform(transform: string): void {
    if (transform === this.transform) return
    this.transform = transform
    this.element.style.transform = transform
  }
}

/**
 * Draws the artboards that rest, those without a live document, on a canvas a little larger than
 * the screen under the live ones, and on a few more between them where one covers a live one
 * ({@link sheetsOf}). The browser composes a few layers instead of one for each artboard, and
 * while a pan, a zoom or a move stays within what they hold, it only moves those layers: with
 * thousands of artboards on screen, drawing each again took the whole frame. 2D canvases, since a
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
  /** Whether an artboard may now go on another canvas, or be the page's to draw. */
  private unsure = false
  /** How the artboards were last shared out. */
  private shared: Sheets<ArtboardSlot> | null = null
  /** The view last drawn, and where the artboards of the page lay in it. */
  private drawn: { view: ProjectorView; content: Rect | null } | null = null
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

  /** An artboard it does not draw changed: it is drawn again only if others change hands for it. */
  review(): void {
    if (this.stale || this.unsure) return
    this.unsure = true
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
    if (!this.stale && !this.unsure && this.follows(view)) return
    const ordered = [...slots].sort((a, b) => a.order - b.order)
    const shared = this.share(ordered)
    const isSure = !this.stale && isSharedAlike(shared, this.shared)
    this.unsure = false
    if (isSure && this.follows(view)) return
    // Held while artboards change hands, which this frame already draws.
    this.stale = true
    this.shared = shared
    for (const slot of ordered) slot.drawOnSurface(shared !== null && !shared.left.has(slot))
    this.stale = false
    const boxes = ordered.flatMap(({ box }) => (box ? [box] : []))
    this.drawn = { view: { ...view }, content: boxes.length > 0 ? computeBounds(boxes) : null }

    this.copies.startFrame()
    for (const [index, canvas] of this.canvases.entries()) {
      const sheet = shared?.sheets.at(index)
      if (index > 0 && !sheet) {
        canvas.empty()
        continue
      }
      canvas.clear(view)
      if (!sheet) continue
      if (sheet.order === null) canvas.moveTo(UNMOVED)
      else canvas.lieIn(view, sheet.order)
      this.drawSheet(canvas, sheet.slots, view)
    }
  }

  destroy(): void {
    for (const canvas of this.canvases) {
      canvas.element.remove()
      canvas.empty()
    }
  }

  /** Shares the artboards out, with a canvas for each sheet; null where the page draws them all. */
  private share(ordered: readonly ArtboardSlot[]): Sheets<ArtboardSlot> | null {
    const shared = sheetsOf(ordered, this.coveredFrom)
    for (let index = 1; index < (shared?.sheets.length ?? 0); index++) {
      const { element } = this.canvasAt(index)
      if (!element.parentNode) this.world.append(element)
    }
    return this.canvases.some(({ lost }) => lost) ? null : shared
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
    const surface = { x: 0, y: 0, width: element.width, height: element.height }
    for (const slot of slots) {
      if (!slot.box || slot.replaced) continue
      // At rest on whole pixels, where a picture taken for this zoom is copied as it is; while
      // the view moves, that would make artboards tremble.
      const place = onSurface(slot.box, view, view.resting)
      if (overlap(place, surface))
        this.drawPicture(context, slot, place, view.zoom * view.pixelRatio)
    }
  }

  /** Shows `view` with what is drawn already, moved there; false when it has to be drawn again. */
  private follows(view: ProjectorView): boolean {
    if (!this.drawn) return false
    const { view: drawn, content } = this.drawn
    if (view.pixelRatio !== drawn.pixelRatio) return false
    const still =
      view.panX === drawn.panX &&
      view.panY === drawn.panY &&
      view.zoom === drawn.zoom &&
      view.width === drawn.width &&
      view.height === drawn.height
    // At rest pictures lie on whole pixels, which only drawing them there does.
    if (view.resting) return drawn.resting && still
    const place = glide(drawn, view, content)
    // Those in the world go with it.
    if (place) this.canvasAt(0).moveTo(place)
    return place !== null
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
