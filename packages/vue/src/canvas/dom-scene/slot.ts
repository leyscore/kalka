import type { DisplayList } from '@kalka/core/display-list'
import type { SceneNode, WrittenHTML } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import type { Vector } from '@kalka/scene-graph/primitives'

import { createArtboardFrame, placeBox, type ArtboardFrameBox } from './frame'
import type { RestingSurface } from './surface'
import { releaseCanvas, type ArtboardThumbnail } from './thumbnails'
import { rank, type ArtboardTier } from './tiers'

/** Marks the element standing in for an artboard that has no live iframe, by its layer id. */
export const STAND_IN_ATTR = 'data-kalka-stand-in'

/** What a placeholder fills its box with: the layer's own solid fill, or nothing. */
function placeholderBackground(node: SceneNode): string {
  const fill = node.fills.find((paint) => paint.visible && paint.type === 'SOLID')
  if (fill?.type !== 'SOLID') return ''
  return colorToCSS({ ...fill.color, a: fill.color.a * fill.opacity * node.opacity })
}

/** A placeholder's corner radii, clockwise from the top left, or the one they share. */
function placeholderRadii(node: SceneNode): number[] {
  if (node.independentCorners) {
    return [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius]
  }
  return [Math.max(0, node.cornerRadius)]
}

/** The layer's own box within its iframe's. */
function innerBox(box: ArtboardFrameBox): ArtboardFrameBox {
  const { ink } = box
  return {
    x: box.x + ink.left,
    y: box.y + ink.top,
    width: Math.max(0, box.width - ink.left - ink.right),
    height: Math.max(0, box.height - ink.top - ink.bottom),
    ink: { top: 0, right: 0, bottom: 0, left: 0 }
  }
}

const STAND_IN_STYLE = 'position:absolute;left:0;top:0;margin:0;padding:0;pointer-events:none'

/** A snapshot bitmap on screen, and what it shows. */
export interface ShownSnapshot {
  /** The artboard's version when it was taken. */
  version: number
  /** Device pixels per canvas unit. */
  scale: number
  pixels: number
}

/** What stands in for an artboard, as a surface draws it: pixels, or a placeholder's fill. */
export type RestingPicture =
  | { source: HTMLCanvasElement }
  | { source: null; fill: string; radii: number[] }

/** What stands in for an artboard without a live iframe, from the sharpest. */
type StandInKind = 'snapshot' | 'thumbnail' | 'placeholder'

/**
 * One artboard as the canvas holds it, which only the projector changes: a live iframe, or,
 * while it has none or the one it has is still loading, a stand-in in its place: the snapshot
 * last taken of it, else its thumbnail, else, until it has one, a placeholder of its fill.
 */
export class ArtboardSlot {
  /** The tier it is held at now. */
  tier: ArtboardTier
  /** The tier its place on screen asks for, which a gesture can hold it from for a while. */
  target: ArtboardTier
  box: ArtboardFrameBox | null = null
  frame: HTMLIFrameElement | null = null
  /** Null until the iframe's document has loaded, and while it has no iframe. */
  doc: Document | null = null
  /** Whether the iframe's document is built with its fonts in, so it can take over from the stand-in. */
  ready = false
  /** Whether the DOM changed since its geometry was last read. */
  stale = true
  /**
   * The layers patched since its geometry was last read, which bound what can have moved; null
   * when anything can have, as after it loads or its fonts or size change.
   */
  patched: Set<string> | null = null
  /**
   * Whether what changed since the last reading derives from the document rather than an edit:
   * the artboard loaded, or a font arrived in it.
   */
  derived = true
  observer: ResizeObserver | null = null
  /** The code its document shows, when it is drawn from code rather than from its layers. */
  written: WrittenHTML | null = null
  /** Whether its layout was read since it was placed on the page, live or offscreen. */
  measured = false
  /** Counts the changes to what it draws, so a snapshot knows whether it still shows it. */
  version = 0
  /**
   * Counts the changes to its layers an edit made, which a thumbnail follows: unlike
   * {@link version}, laying the artboard out as the document already holds it does not count, so
   * a thumbnail kept from an earlier session still shows it once it is laid out.
   */
  content = 0
  /** The key of what its layers draw as the document holds them; null until taken or after an edit. */
  key: string | null = null
  /**
   * The key of the thumbnail it took over from a canvas that went, until the key of what it
   * draws is known and tells whether that thumbnail still shows it.
   */
  adoptedKey: string | null = null
  /** Whether a thumbnail kept for its key was looked for since its last edit. */
  looked = false
  /** Whether a thumbnail for its key is kept, or was asked to be. */
  kept = false
  /** Its display list, with the content version it describes. */
  list: { content: number; list: DisplayList } | null = null
  /** Whether a display list for its key was looked for or asked of the browser since its last edit. */
  listed = false

  /** The display list that draws it as it is now, if it has one. */
  get drawable(): DisplayList | null {
    return this.list?.content === this.content ? this.list.list : null
  }

  /** An edit changed its layers: its thumbnail and key no longer show them. */
  edited(): void {
    this.content++
    this.adoptedKey = null
    this.key = null
    this.looked = false
    this.kept = false
    this.listed = false
  }
  snapshot: ShownSnapshot | null = null
  /**
   * Its thumbnail, kept while it is on the page, even once it no longer shows what the
   * artboard draws: an older picture of it beats an empty box until a new one is taken.
   */
  thumbnail: ArtboardThumbnail | null = null
  /** The version a snapshot could not be taken of, so it is not tried again until it changes. */
  failedCapture: number | null = null
  /** Holds keeping it live, such as a text edit inside it or a feature reading its DOM. */
  retained = 0
  /** Hidden because a preview stands in for it. */
  replaced = false
  /** Called once with whether it became live, by those waiting for it to. */
  readonly waiters: ((live: boolean) => void)[] = []
  private standIn: HTMLElement | null = null
  /** The display its stand-in was last given; null for one just put in. Styles are slow to read. */
  private standInDisplay: string | null = null
  private standInKind: StandInKind | null = null
  private blend = ''
  /** Its place in the canvas's stacking order. */
  order = 0
  /** What stands in for it, while something does. */
  picture: RestingPicture | null = null
  /** Whether one surface draws its stand-in with the others, rather than its own element. */
  private onSurface = false

  constructor(
    readonly id: string,
    private readonly world: HTMLElement,
    tier: ArtboardTier,
    /** The surface that may draw its stand-in, told when what draws it, or where, changes. */
    private readonly surface: Pick<RestingSurface, 'invalidate' | 'review'> | null = null
  ) {
    this.tier = tier
    this.target = tier
  }

  /** The elements that draw it, in stacking order. */
  get elements(): HTMLElement[] {
    const elements: HTMLElement[] = []
    if (this.frame) elements.push(this.frame)
    if (this.standIn) elements.push(this.standIn)
    return elements
  }

  /** Whether it blends with what lies below it. */
  get blended(): boolean {
    return this.blend !== ''
  }

  /** Leaves its stand-in to a surface to draw, or takes it back into the page. */
  drawOnSurface(onSurface: boolean): void {
    if (this.onSurface === onSurface) return
    this.onSurface = onSurface
    this.applyStyle()
  }

  get live(): boolean {
    return this.frame !== null
  }

  /** Creates its iframe; `loaded` runs once its document is there. */
  wake(loaded: (slot: ArtboardSlot) => void): void {
    if (this.frame) return
    const frame = createArtboardFrame(this.world.ownerDocument, this.id)
    frame.style.visibility = 'hidden'
    this.frame = frame
    this.doc = null
    this.ready = false
    this.stale = true
    this.patched = null
    this.derived = true
    frame.addEventListener(
      'load',
      () => {
        if (this.frame !== frame) return
        this.doc = frame.contentDocument
        loaded(this)
      },
      { once: true }
    )
    this.applyStyle()
    // Inserted where its stand-in is, so it stacks in the same place.
    if (this.standIn) this.standIn.before(frame)
    else if (this.box) this.world.append(frame)
  }

  /** Frees its iframe, its document and script realm with it; its stand-in shows instead. */
  sleep(node: SceneNode | undefined): void {
    this.observer?.disconnect()
    this.observer = null
    this.frame?.remove()
    this.frame = null
    this.doc = null
    this.written = null
    this.ready = false
    if (node) this.showPlaceholder(node)
  }

  /** Its iframe shows its document: the stand-in goes, with the snapshot it held. */
  markReady(): void {
    if (!this.frame || this.ready) return
    this.ready = true
    this.dropStandIn()
    this.applyVisibility()
    for (const resolve of this.waiters.splice(0)) resolve(true)
  }

  /**
   * Shows its thumbnail, or a placeholder of the layer's fill until it has one, unless a stand-in
   * is already shown.
   */
  showPlaceholder(node: SceneNode): void {
    if (this.standIn) return
    if (this.thumbnail) {
      this.showThumbnail(this.thumbnail)
      return
    }
    const element = this.world.ownerDocument.createElement('div')
    element.setAttribute(STAND_IN_ATTR, this.id)
    element.setAttribute('aria-hidden', 'true')
    element.style.cssText = STAND_IN_STYLE
    this.insertStandIn(element, 'placeholder', this.paintPlaceholder(element, node))
  }

  /** Repaints a placeholder from the layer, as after an edit. */
  updatePlaceholder(node: SceneNode): void {
    if (!this.standIn || this.standInKind !== 'placeholder') return
    this.picture = this.paintPlaceholder(this.standIn, node)
    this.surface?.invalidate()
  }

  /**
   * Keeps a new thumbnail, the one it held let go. It stands in at once where the artboard showed
   * a placeholder or an older thumbnail; a snapshot or a ready iframe stays.
   */
  setThumbnail(thumbnail: ArtboardThumbnail): void {
    const previous = this.thumbnail
    this.thumbnail = thumbnail
    if (!this.ready && this.standInKind !== 'snapshot' && (this.standIn || !this.frame)) {
      this.dropStandIn()
      this.showThumbnail(thumbnail)
    }
    if (previous && previous !== thumbnail) releaseCanvas(previous.canvas)
  }

  /** Device pixels per canvas unit of the picture standing in for it; null when none does. */
  get shownScale(): number | null {
    if (this.standInKind === 'snapshot') return this.snapshot?.scale ?? null
    if (this.standInKind === 'thumbnail') return this.thumbnail?.scale ?? null
    return null
  }

  /** Shows a snapshot bitmap as its stand-in, unless its iframe has taken over meanwhile. */
  showSnapshot(bitmap: ImageBitmap, version: number, scale: number): boolean {
    if (this.ready) {
      bitmap.close()
      return false
    }
    const canvas = this.world.ownerDocument.createElement('canvas')
    canvas.setAttribute(STAND_IN_ATTR, this.id)
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = STAND_IN_STYLE
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('bitmaprenderer')
    if (!context) {
      bitmap.close()
      return false
    }
    context.transferFromImageBitmap(bitmap)
    this.dropStandIn()
    this.snapshot = { version, scale, pixels: canvas.width * canvas.height }
    this.insertStandIn(canvas, 'snapshot', { source: canvas })
    return true
  }

  /** Lets the snapshot go, for its thumbnail or a placeholder; the bitmap's memory goes with it. */
  dropSnapshot(node: SceneNode | undefined): void {
    if (!this.snapshot) return
    this.dropStandIn()
    if (!this.ready && node) this.showPlaceholder(node)
  }

  /** Places what draws it over `box`, blended with what lies below as `blend` says. */
  place(box: ArtboardFrameBox, blend: string): void {
    this.box = box
    this.blend = blend
    this.applyStyle()
  }

  /** Takes what draws it, its size and all it reaches past the layer kept, to the layer's place. */
  moveTo(origin: Vector): void {
    if (!this.box) return
    const { ink } = this.box
    const x = origin.x - ink.left
    const y = origin.y - ink.top
    if (this.box.x === x && this.box.y === y) return
    this.box = { ...this.box, x, y }
    this.applyStyle()
  }

  /** Its place in the canvas's stacking order. */
  setOrder(order: number): void {
    if (this.order === order) return
    this.order = order
    this.applyStyle()
  }

  /** Paints its iframe on screen only when visible and ready; the stand-in shows until then. */
  applyVisibility(): void {
    for (const element of this.elements) {
      if (element.dataset.kalkaTier !== this.tier) element.dataset.kalkaTier = this.tier
    }
    if (this.frame) {
      const shown = this.ready && this.tier === 'visible' && !this.replaced
      const visibility = shown ? '' : 'hidden'
      if (this.frame.style.visibility !== visibility) this.frame.style.visibility = visibility
    }
    if (this.standIn) {
      this.surface?.invalidate()
      const visibility = this.replaced ? 'hidden' : ''
      if (this.standIn.style.visibility !== visibility) this.standIn.style.visibility = visibility
    }
    this.applyReach()
  }

  /**
   * Takes its stand-in out of the page's rendering while the artboard is far from the screen,
   * and puts it back, pixels kept, as it comes near. Each stand-in is a layer the browser sorts
   * again on every frame that changes the page: with thousands left in, a pan over a large page
   * spent most of each frame sorting pictures nobody saw.
   */
  applyReach(): void {
    if (!this.standIn) return
    const away = rank(this.tier) > rank('near') && rank(this.target) > rank('near')
    const display = away || this.onSurface ? 'none' : ''
    if (this.standInDisplay === display) return
    this.standInDisplay = display
    this.standIn.style.display = display
  }

  destroy(): void {
    this.sleep(undefined)
    this.dropStandIn()
    if (this.thumbnail) releaseCanvas(this.thumbnail.canvas)
    this.thumbnail = null
    for (const resolve of this.waiters.splice(0)) resolve(false)
  }

  /** The thumbnail's own canvas, stretched over the artboard's box: its pixels are held once. */
  private showThumbnail({ canvas }: ArtboardThumbnail): void {
    canvas.setAttribute(STAND_IN_ATTR, this.id)
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = STAND_IN_STYLE
    this.insertStandIn(canvas, 'thumbnail', { source: canvas })
  }

  private paintPlaceholder(element: HTMLElement, node: SceneNode): RestingPicture {
    const background = placeholderBackground(node)
    const radii = placeholderRadii(node)
    const rounded = radii.some((corner) => corner > 0)
    const radius = rounded ? radii.map((corner) => `${corner}px`).join(' ') : ''
    if (element.style.background !== background) element.style.background = background
    if (element.style.borderRadius !== radius) element.style.borderRadius = radius
    return { source: null, fill: background || 'transparent', radii }
  }

  private insertStandIn(element: HTMLElement, kind: StandInKind, picture: RestingPicture): void {
    this.standIn = element
    this.standInDisplay = null
    this.picture = picture
    this.standInKind = kind
    this.applyStyle()
    this.applyReach()
    // After its iframe, or where the projector places the artboard next.
    if (this.frame) this.frame.after(element)
    else this.world.append(element)
  }

  private dropStandIn(): void {
    this.standIn?.remove()
    this.standIn = null
    this.standInKind = null
    this.picture = null
    this.snapshot = null
    this.surface?.invalidate()
  }

  private applyStyle(): void {
    const box = this.box
    const order = String(this.order)
    // A live artboard is not on the surface: where it goes only says what the page draws over it.
    if (this.picture) this.surface?.invalidate()
    else this.surface?.review()
    for (const element of this.elements) {
      // Placed again when the page takes it back.
      if (element === this.standIn && this.onSurface) continue
      const style = element.style
      // A placeholder covers the layer's own box, inside what its iframe reaches past it.
      const placeholder = element === this.standIn && this.standInKind === 'placeholder'
      if (box) placeBox(element, placeholder ? innerBox(box) : box)
      if (style.mixBlendMode !== this.blend) style.mixBlendMode = this.blend
      if (style.zIndex !== order) style.zIndex = order
    }
    this.applyVisibility()
  }
}
