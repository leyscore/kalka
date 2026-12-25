import type { SceneGraph } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { readClipFrames } from './clips'
import { composeOverview, type ArtboardOverview } from './overview'
import {
  jobRank,
  pictureJob,
  picturePriority,
  SNAPSHOT_RESCALE,
  type PictureJob
} from './picture-jobs'
import type { ArtboardSlot } from './slot'
import { withSmallPhotos } from './small-photos'
import {
  EmbeddedFonts,
  rasterizeSnapshot,
  snapshotImage,
  snapshotScale,
  type SnapshotSource
} from './snapshot'
import {
  keptThumbnail,
  keptThumbnailScale,
  LIST_PICTURE_DRAWN_PIXELS,
  LIST_PICTURE_MAX_PIXELS,
  releaseCanvas,
  thumbnailKey,
  thumbnailRoom,
  thumbnailScale,
  type ArtboardThumbnail,
  type ParkedThumbnail,
  type ThumbnailCache
} from './thumbnails'
import {
  artboardTier,
  isLive,
  rank,
  PICTURE_STRETCH,
  wakesDuringGesture,
  type ArtboardTier,
  type PictureLimit,
  type TierView
} from './tiers'

/** Artboards woken in one frame at most, so a zoom out that shows many spreads the work. */
const WAKES_PER_FRAME = 2
/**
 * Layers an artboard pictured on screen holds at most to wake while a zoom goes on. Loading and
 * reading a document takes about a quarter of a millisecond a layer: a zoom past where snapshots
 * stand in for artboards of 400 layers woke some twenty of them, and dropped a third of its
 * frames. A larger one is drawn sharp once the zoom rests.
 */
const WAKES_IN_ZOOM_LAYERS = 100
/** Artboards put to sleep in one frame at most. */
const SLEEPS_PER_FRAME = 4
/**
 * Snapshots and thumbnails taken at once at most. Building one runs on the main thread; drawing
 * and encoding it do not, so a few in flight keep the browser busy while the page stays free.
 */
const CAPTURES_IN_FLIGHT = 4
/**
 * Artboards held live at most, on screen and near it: an iframe holds a whole document and
 * script realm, so a view near many keeps only the nearest live and pictures the rest.
 */
export const LIVE_IFRAMES = 16
/** Kept thumbnails looked up at once at most: reading one costs the page little. */
const LOOKUPS_IN_FLIGHT = 64
/**
 * Thumbnails the app draws to keep and display lists it asks of the browser at once at most,
 * each in a hidden window of its own.
 */
const KEEPS_IN_FLIGHT = 4
/** Pictures redrawn from their display lists at once at most while a gesture zooms. */
const REFINES_IN_FLIGHT = 2
/**
 * How many artboards may be due sharper pictures for a gesture to draw them as it goes. Past that
 * they are a few pixels wide and never done before it ends, while each one takes the graphics card
 * from the gesture and has the whole view drawn again: they wait for the view to rest.
 */
const REFINES_IN_GESTURE = 100
/**
 * A picture drawn from a display list stands in for an artboard on screen at any zoom, within
 * {@link LIST_PICTURE_MAX_PIXELS}.
 */
const LIST_LIMIT: PictureLimit = {
  maxPixels: LIST_PICTURE_MAX_PIXELS,
  zoom: { enter: Infinity, leave: Infinity }
}

/** What the projector needs to know of the view to hold each artboard at its tier. */
export interface ProjectorView extends TierView {
  /** Device pixels per CSS pixel, which snapshots are taken at. */
  pixelRatio: number
  /** False during a gesture: artboards wake and sleep once the view rests. */
  resting: boolean
}

/** What the projector does for its artboards as they move between tiers. */
export interface ArtboardSlotsHost {
  graph(): SceneGraph
  destroyed(): boolean
  /** Creates the iframe of a slot that sleeps. */
  wake(slot: ArtboardSlot): void
  /** Frees the iframe of a live slot. */
  sleep(slot: ArtboardSlot): void
  /** Whether a layer inside the artboard is edited in place, which keeps it live. */
  holdsLock(artboardId: string): boolean
  /**
   * The artboards that hold what the user works on, such as the selection: each stays live
   * where it would be pictured, so a gesture on it draws as it goes. Past {@link LIVE_IFRAMES},
   * only that there are more.
   */
  activeArtboards(): ReadonlySet<string>
  /** Asks for an artboard's layout to be read on the next frame. */
  reflow(artboardId: string): void
  /** Asks for a frame: a feature waits on a tier change. */
  changed(): void
  /** What a snapshot of the artboard is drawn from. */
  snapshotSource(artboardId: string): SnapshotSource
  /** Where thumbnails are kept between sessions, if anywhere. */
  readonly thumbnails?: ThumbnailCache
  /**
   * What else than its layers changes how an artboard draws, for its thumbnail's key; null until
   * known, and thumbnails are not looked up meanwhile.
   */
  thumbnailContext(): string | null
  readonly ownerDocument: Document
}

/**
 * The page's artboards and the tier each is held at, which only the projector drives. It moves
 * artboards between tiers as the view asks, keeps those features hold live, and takes the
 * snapshots of those that sleep nearby.
 */
export class ArtboardSlots {
  private readonly slots = new Map<string, ArtboardSlot>()
  private readonly embeddedFonts = new EmbeddedFonts()
  private view: ProjectorView | null = null
  /** The artboards holding what the user works on, for the pass that applies tiers. */
  private active: ReadonlySet<string> | null = null
  /** Artboards whose picture is being taken. */
  private readonly inFlight = new Set<ArtboardSlot>()
  /** Artboards whose kept thumbnail is being looked up. */
  private readonly looking = new Set<ArtboardSlot>()
  /** Artboards whose thumbnail the app is drawing to keep. */
  private readonly keeping = new Set<ArtboardSlot>()
  /** Which way, on screen, the view last panned, as a unit vector; null after a zoom. */
  private heading: Vector | null = null
  /** Page children previews stand in for, hidden meanwhile. */
  replaced: ReadonlySet<string> = new Set()

  constructor(private readonly host: ArtboardSlotsHost) {}

  get(id: string): ArtboardSlot | undefined {
    return this.slots.get(id)
  }

  set(slot: ArtboardSlot): void {
    this.slots.set(slot.id, slot)
  }

  delete(id: string): void {
    this.slots.delete(id)
  }

  values(): IterableIterator<ArtboardSlot> {
    return this.slots.values()
  }

  keys(): IterableIterator<string> {
    return this.slots.keys()
  }

  entries(): IterableIterator<[string, ArtboardSlot]> {
    return this.slots.entries()
  }

  clear(): void {
    for (const slot of this.slots.values()) slot.destroy()
    this.slots.clear()
  }

  /**
   * Leaves every artboard's thumbnail for the canvas that takes this one's place, when the app
   * has somewhere to leave them; those left before and never taken go.
   */
  park(): void {
    const parked = this.host.thumbnails?.parked
    if (!parked) return
    const graph = this.host.graph()
    for (const left of parked.get(graph)?.values() ?? []) releaseCanvas(left.canvas)
    const thumbnails = new Map<string, ParkedThumbnail>()
    for (const slot of this.slots.values()) {
      const thumbnail = slot.thumbnail
      const key = slot.key ?? slot.adoptedKey
      if (!thumbnail || !key || thumbnail.content !== slot.content) continue
      thumbnails.set(slot.id, {
        key,
        kept: thumbnail.kept,
        scale: thumbnail.scale,
        canvas: thumbnail.canvas
      })
      // Its pixels are the next canvas's now.
      slot.thumbnail = null
    }
    parked.set(graph, thumbnails)
  }

  /** Gives a new artboard the thumbnail a canvas that went left for it, shown at once. */
  adopt(slot: ArtboardSlot): void {
    const left = this.host.thumbnails?.parked?.get(this.host.graph())
    const thumbnail = left?.get(slot.id)
    if (!left || !thumbnail) return
    left.delete(slot.id)
    slot.adoptedKey = thumbnail.key
    slot.setThumbnail({
      content: slot.content,
      kept: thumbnail.kept,
      scale: thumbnail.scale,
      canvas: thumbnail.canvas
    })
  }

  setView(view: ProjectorView): void {
    const previous = this.view
    if (previous && previous.zoom !== view.zoom) this.heading = null
    else if (previous) {
      // The view travels the other way from its pan: content to the right comes in as it drops.
      const x = previous.panX - view.panX
      const y = previous.panY - view.panY
      const length = Math.hypot(x, y)
      if (length > 0) this.heading = { x: x / length, y: y / length }
    }
    this.view = view
  }

  /** Keeps an artboard live, woken if it sleeps, until the returned release. */
  retain(artboardId: string): () => void {
    const slot = this.slots.get(artboardId)
    if (!slot) return () => undefined
    slot.retained++
    this.host.changed()
    let released = false
    return () => {
      if (released) return
      released = true
      slot.retained = Math.max(0, slot.retained - 1)
      this.host.changed()
    }
  }

  /** Resolves once an artboard is live and shows the graph; false when it left the page first. */
  whenLive(artboardId: string): Promise<boolean> {
    const slot = this.slots.get(artboardId)
    if (!slot) return Promise.resolve(false)
    if (slot.ready) return Promise.resolve(true)
    const release = this.retain(artboardId)
    return new Promise<boolean>((resolve) => {
      slot.waiters.push((live) => {
        release()
        resolve(live)
      })
    })
  }

  setReplaced(ids: ReadonlySet<string>): void {
    this.replaced = ids
    for (const slot of this.slots.values()) {
      const replaced = ids.has(slot.id)
      if (slot.replaced === replaced) continue
      slot.replaced = replaced
      slot.applyVisibility()
    }
  }

  /** Whether every artboard is drawn: by its document, or a picture of what it draws now. */
  get pictured(): boolean {
    return this.slots.size > 0 && this.undrawn === 0
  }

  /** How many artboards are drawn neither by their document nor by a picture of what they draw now. */
  get undrawn(): number {
    let undrawn = 0
    for (const slot of this.slots.values()) {
      if (slot.ready || slot.snapshot?.version === slot.version) continue
      if (slot.thumbnail?.content !== slot.content) undrawn++
    }
    return undrawn
  }

  /** One picture of every artboard from its thumbnail; null until each has a current one. */
  overview(maxPixels: number): ArtboardOverview | null {
    const picture = composeOverview(this.slots.values(), maxPixels)
    if (!picture) return null
    const lists = new Map<string, string>()
    for (const slot of this.slots.values()) {
      if (slot.drawable && slot.key) lists.set(slot.id, slot.key)
    }
    return { ...picture, lists }
  }

  /** The tier the view asks for; something reading or editing its DOM keeps it live. */
  targetTier(slot: ArtboardSlot): ArtboardTier {
    const view = this.view
    const limit = slot.drawable ? LIST_LIMIT : undefined
    let tier: ArtboardTier =
      view && slot.box ? artboardTier(slot.box, view, slot.tier, view.pixelRatio, limit) : 'visible'
    const held = slot.retained > 0 || this.host.holdsLock(slot.id)
    if (tier === 'pictured' && (held || this.isActive(slot.id))) tier = 'visible'
    if (held && rank(tier) > rank('near')) tier = 'near'
    return tier
  }

  /**
   * Moves artboards to the tiers the view asks for. Painting stops and starts at once; waking
   * and sleeping wait for the view to rest, a few artboards a frame. True while some are left.
   */
  apply(): boolean {
    // Read once for the pass: with every artboard selected, asking for each artboard walked the
    // whole selection, and a frame of a pan took three times its budget.
    this.active = this.host.activeArtboards()
    try {
      return this.applyTargets()
    } finally {
      this.active = null
    }
  }

  /**
   * Whether the artboard holds what the user works on. More artboards than can be live at
   * once are not worked in one by one: selecting every artboard of a large page woke the
   * document of each, hundreds of them, for a selection that moves or aligns them as boxes.
   */
  private isActive(artboardId: string): boolean {
    const active = this.active ?? this.host.activeArtboards()
    return active.size <= LIVE_IFRAMES && active.has(artboardId)
  }

  private applyTargets(): boolean {
    const view = this.view
    if (!view) return false
    const budget = { wakes: WAKES_PER_FRAME, sleeps: SLEEPS_PER_FRAME }
    const targets = new Map<ArtboardSlot, { target: ArtboardTier; urgent: boolean }>()
    for (const slot of this.slots.values()) {
      let target = this.targetTier(slot)
      // A zoom in on a pictured artboard draws it sharp as it goes, from its iframe, and so does
      // a pan that brings a blurry sleeping one on screen. One with a display list is drawn
      // again from it instead, while the list stands in.
      const urgent =
        !view.resting &&
        wakesDuringGesture(slot.tier, target, this.shownStretch(slot, view), !!slot.drawable) &&
        !(slot.tier === 'pictured' && this.holdsMoreThan(slot.id, WAKES_IN_ZOOM_LAYERS))
      if (urgent) target = 'visible'
      targets.set(slot, { target, urgent })
    }
    this.capNear(targets, view)
    let left = false
    for (const [slot, { target, urgent }] of targets) {
      slot.target = target
      if (isLive(target)) left = !this.keepLive(slot, target, view, budget, urgent) || left
      else left = !this.letSleep(slot, target, view, budget) || left
      slot.applyReach()
    }
    this.refine(view)
    return left
  }

  /** Whether an artboard holds more than `most` layers, counted no further than that. */
  private holdsMoreThan(artboardId: string, most: number): boolean {
    const graph = this.host.graph()
    const waiting = [artboardId]
    let found = 0
    for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
      const inside = graph.getNode(id)?.childIds ?? []
      found += inside.length
      if (found > most) return true
      waiting.push(...inside)
    }
    return false
  }

  /**
   * Draws pictured artboards again from their display lists as a zoom stretches or shrinks their
   * pictures, during the gesture: a list draws off the page's thread, so nothing waits for the
   * view to rest and no artboard wakes.
   */
  private refine(view: ProjectorView): void {
    if (view.resting || this.inFlight.size >= REFINES_IN_FLIGHT) return
    const due: ArtboardSlot[] = []
    for (const slot of this.slots.values()) {
      if (slot.live || slot.target !== 'pictured' || !slot.drawable || this.inFlight.has(slot))
        continue
      const stretch = this.stretch(slot, view)
      if (stretch > PICTURE_STRETCH || stretch < 1 / PICTURE_STRETCH / 2) due.push(slot)
    }
    if (due.length > REFINES_IN_GESTURE) return
    due.sort((a, b) => this.priority(a, view) - this.priority(b, view))
    for (const slot of due.slice(0, REFINES_IN_FLIGHT - this.inFlight.size)) {
      const box = slot.box
      if (!box) continue
      const scale = snapshotScale(box, view.zoom, view.pixelRatio, LIST_PICTURE_DRAWN_PIXELS)
      this.inFlight.add(slot)
      void this.takeSnapshot(slot, scale)
        .catch(() => false)
        .finally(() => {
          this.inFlight.delete(slot)
          this.host.changed()
        })
    }
  }

  /**
   * Keeps at most {@link LIVE_IFRAMES} artboards live: those near the screen past the cap, the
   * farthest first, show their pictures instead. On screen, held or worked on, one stays live.
   */
  private capNear(
    targets: Map<ArtboardSlot, { target: ArtboardTier; urgent: boolean }>,
    view: ProjectorView
  ): void {
    const near: ArtboardSlot[] = []
    let live = 0
    for (const [slot, { target }] of targets) {
      if (target === 'near' && slot.retained === 0 && !this.host.holdsLock(slot.id)) near.push(slot)
      else if (isLive(target)) live++
    }
    const room = Math.max(0, LIVE_IFRAMES - live)
    if (near.length <= room) return
    // Reckoned once for each: a pan over thousands of artboards sorts hundreds on every frame.
    const ranked = near.map((slot) => ({ slot, priority: this.priority(slot, view) }))
    ranked.sort((a, b) => a.priority - b.priority)
    for (const { slot } of ranked.slice(room)) targets.set(slot, { target: 'far', urgent: false })
  }

  /** How many times the view's zoom blows up the picture a slot shows; 1 without one. */
  private stretch(slot: ArtboardSlot, view: ProjectorView): number {
    return this.shownStretch(slot, view) ?? 1
  }

  /** How far the view blows up the picture shown for the slot; null when it shows none. */
  private shownStretch(slot: ArtboardSlot, view: ProjectorView): number | null {
    const scale = slot.shownScale
    if (scale === null) return null
    return (view.zoom * view.pixelRatio) / scale
  }

  /**
   * Whether the slot's thumbnail draws it as well as a snapshot would, at this zoom, for a
   * snapshot of `kind`: one taken now would hold no more pixels.
   */
  private thumbnailSuffices(
    slot: ArtboardSlot,
    view: ProjectorView,
    kind: 'pictured' | 'far'
  ): boolean {
    const thumbnail = slot.thumbnail
    if (!slot.box || thumbnail?.content !== slot.content) return false
    // As the snapshot due next is sized: reckoned smaller, the one it holds would be let go for
    // its thumbnail and drawn again at once, over and over.
    const maxPixels = slot.drawable ? LIST_PICTURE_DRAWN_PIXELS : undefined
    const scale = snapshotScale(slot.box, view.zoom, view.pixelRatio, maxPixels)
    return scale <= thumbnail.scale * SNAPSHOT_RESCALE[kind]
  }

  /** Brings a slot to a live tier; false when it has to wait. */
  private keepLive(
    slot: ArtboardSlot,
    target: ArtboardTier,
    view: ProjectorView,
    budget: { wakes: number },
    urgent: boolean
  ): boolean {
    if (!slot.live) {
      // A feature waiting on it, or a zoom in on its snapshot, cannot wait for the view to rest.
      if ((!view.resting && slot.retained === 0 && !urgent) || budget.wakes <= 0) return false
      budget.wakes--
      this.host.wake(slot)
    }
    if (slot.tier !== target) {
      slot.tier = target
      slot.applyVisibility()
    }
    return true
  }

  /** Brings a slot to a tier without an iframe; false when it has to wait. */
  private letSleep(
    slot: ArtboardSlot,
    target: ArtboardTier,
    view: ProjectorView,
    budget: { sleeps: number }
  ): boolean {
    if (slot.live && target === 'pictured' && this.sleepsOnThumbnail(slot, view)) {
      if (budget.sleeps <= 0) return false
      budget.sleeps--
      this.host.sleep(slot)
      slot.tier = 'pictured'
      slot.applyVisibility()
      return true
    }
    // A live artboard is pictured once its snapshot is taken, which puts it to sleep; on screen
    // meanwhile, it paints.
    if (slot.live && target === 'pictured') {
      if (slot.tier !== 'visible') {
        slot.tier = 'visible'
        slot.applyVisibility()
      }
      return true
    }
    if (slot.live) {
      if (!view.resting || budget.sleeps <= 0) {
        // Off screen, it stops painting while it waits.
        if (slot.tier === 'visible') {
          slot.tier = 'near'
          slot.applyVisibility()
        }
        return false
      }
      // An edit in it holds it.
      if (this.host.holdsLock(slot.id)) return true
      // Its layout is read before its document goes, on the next frame.
      if (slot.stale && slot.doc) {
        this.host.reflow(slot.id)
        return false
      }
      budget.sleeps--
      this.host.sleep(slot)
    }
    slot.tier = target
    if (this.outgrewSnapshot(slot, target, view)) {
      slot.dropSnapshot(this.host.graph().getNode(slot.id))
    }
    return true
  }

  /** Whether a live artboard to be pictured can sleep now, its thumbnail picturing it as well. */
  private sleepsOnThumbnail(slot: ArtboardSlot, view: ProjectorView): boolean {
    if (!view.resting || slot.stale || this.host.holdsLock(slot.id)) return false
    return this.thumbnailSuffices(slot, view, 'pictured')
  }

  /**
   * Whether a sleeping artboard's snapshot can go for its thumbnail: far from the screen, or
   * zoomed out past where it holds more than the thumbnail.
   */
  private outgrewSnapshot(slot: ArtboardSlot, target: ArtboardTier, view: ProjectorView): boolean {
    if (!slot.snapshot) return false
    if (target === 'dormant') return true
    if (!view.resting || (target !== 'pictured' && target !== 'far')) return false
    return this.thumbnailSuffices(slot, view, target)
  }

  /**
   * Whether a picture is due and another can be taken now: a snapshot of an artboard on screen
   * or in the far tier, or a thumbnail any artboard lacks.
   */
  get needsCapture(): boolean {
    return this.nextCapture() !== null
  }

  /**
   * Starts the picture due next, those the view shows first, nearest its middle first; resolves
   * with whether one was shown. Building it runs before the first wait; drawing it does not.
   */
  async captureNext(): Promise<boolean> {
    const job = this.nextCapture()
    if (!job) return false
    const slot = job.slot
    const pool = this.poolOf(job.kind)
    pool.add(slot)
    try {
      if (job.kind === 'keep') return await this.keepThumbnail(slot)
      if (job.kind === 'list') return await this.captureList(slot)
      if (job.kind === 'lookup') return await this.lookUpThumbnail(slot)
      return job.kind === 'thumbnail'
        ? await this.takeThumbnail(slot)
        : await this.takeSnapshot(slot, job.scale)
    } finally {
      pool.delete(slot)
    }
  }

  /** The artboards in flight for a kind of picture: those it shares a limit with. */
  private poolOf(kind: PictureJob['kind']): Set<ArtboardSlot> {
    if (kind === 'keep' || kind === 'list') return this.keeping
    return kind === 'lookup' ? this.looking : this.inFlight
  }

  /** Whether another picture of a kind can start now. */
  private hasRoom(kind: PictureJob['kind']): boolean {
    if (kind === 'keep' || kind === 'list') return this.keeping.size < KEEPS_IN_FLIGHT
    if (kind === 'lookup') return this.looking.size < LOOKUPS_IN_FLIGHT
    return this.inFlight.size < CAPTURES_IN_FLIGHT
  }

  /**
   * Looks up the thumbnail kept for what an artboard draws, keyed before it is laid out, and
   * shows it: a document opened again shows every artboard at once.
   */
  private async lookUpThumbnail(slot: ArtboardSlot): Promise<boolean> {
    const cache = this.host.thumbnails
    if (!cache || !slot.box) return false
    const content = slot.content
    const context = this.host.thumbnailContext()
    if (context === null) return false
    const key = await thumbnailKey(this.host.graph(), slot.id, context)
    // An edit meanwhile: looked up again from what it draws now.
    if (slot.content !== content) return false
    slot.key = key
    slot.looked = true
    // A thumbnail taken over from a canvas that went still shows the artboard when it was drawn
    // for the same key; otherwise it is an older picture, shown until a new one is.
    const adopted = slot.adoptedKey !== null && slot.adoptedKey === key
    if (slot.adoptedKey !== null && slot.thumbnail) slot.thumbnail.content = adopted ? content : -1
    slot.adoptedKey = null
    if (!key) return false
    const [shown, list] = await Promise.all([
      adopted || this.showKept(slot, key, content),
      cache.lists?.get(key).catch(() => null) ?? null
    ])
    if (list && slot.content === content && list.unsupported.length === 0) {
      slot.list = { content, list }
      slot.listed = true
      this.host.changed()
    }
    if (shown) {
      slot.kept = true
      return true
    }
    // A list kept without its thumbnail draws it, and keeps it for the next time.
    return slot.drawable ? this.thumbnailFromList(slot, key) : false
  }

  /**
   * Has the browser describe an artboard as a display list, keeps it for its key, and draws the
   * artboard's thumbnail from it: every picture of the artboard is then drawn from the list, off
   * the page's thread, until an edit.
   */
  private async captureList(slot: ArtboardSlot): Promise<boolean> {
    const lists = this.host.thumbnails?.lists
    const key = slot.key
    if (!lists?.capture || !key) return false
    slot.listed = true
    const content = slot.content
    const list = await lists.capture(key, this.host.graph(), slot.id).catch(() => null)
    // One the list does not describe whole keeps the pictures the browser takes of it.
    if (!list || list.unsupported.length > 0) return false
    if (this.host.destroyed() || this.slots.get(slot.id) !== slot || slot.content !== content) {
      return false
    }
    slot.list = { content, list }
    this.host.changed()
    return this.thumbnailFromList(slot, key)
  }

  /** Gives an artboard a thumbnail just taken, whose pixels move to the canvas that shows it. */
  private show(slot: ArtboardSlot, taken: Omit<ArtboardThumbnail, 'canvas'>, bitmap: ImageBitmap) {
    const room = thumbnailRoom(this.slots.size)
    slot.setThumbnail(keptThumbnail(taken, bitmap, room, this.host.ownerDocument))
  }

  /** Draws an artboard's thumbnail from its display list, shows it and keeps it for its key. */
  private async thumbnailFromList(slot: ArtboardSlot, key: string): Promise<boolean> {
    const box = slot.box
    const content = slot.content
    if (!box) return false
    const scale = keptThumbnailScale(box)
    const bitmap = await this.drawList(slot, scale)
    if (!bitmap) return false
    if (this.host.destroyed() || this.slots.get(slot.id) !== slot || slot.content !== content) {
      bitmap.close()
      return false
    }
    slot.kept = true
    this.host.thumbnails?.keep?.(key, bitmap)
    this.show(slot, { content, kept: true, scale }, bitmap)
    if (slot.live && slot.target === 'pictured') this.host.changed()
    return true
  }

  /**
   * A picture of an artboard from its display list; null without one, or when the list cannot be
   * drawn as the browser drew it, which lets the list go. The view then asks for its tier again,
   * since a snapshot taken in the page stands in for less than a list does.
   */
  private async drawList(slot: ArtboardSlot, scale: number): Promise<ImageBitmap | null> {
    const lists = this.host.thumbnails?.lists
    const list = slot.drawable
    const key = slot.key
    if (!lists || !list || !key) return null
    const bitmap = await lists.draw(key, list, scale, this.host.graph()).catch(() => null)
    if (!bitmap && slot.list?.list === list) {
      slot.list = null
      this.host.changed()
    }
    return bitmap
  }

  /**
   * Has the app draw an artboard's thumbnail and keep it for its key, for the next session, then
   * shows it: drawn by the browser as the canvas draws, off the page's thread.
   */
  private async keepThumbnail(slot: ArtboardSlot): Promise<boolean> {
    const cache = this.host.thumbnails
    const key = slot.key
    const box = slot.box
    if (!cache?.fill || !key || !box) return false
    // Its display list draws it off the page's thread, where the app would lay a page out.
    if (slot.drawable && (await this.thumbnailFromList(slot, key))) return true
    slot.kept = true
    const content = slot.content
    const drawn = await cache.fill(key, this.host.graph(), slot.id, keptThumbnailScale(box))
    if (!drawn || slot.content !== content || slot.thumbnail?.kept) return false
    return this.showKept(slot, key, content)
  }

  /** Shows the thumbnail kept for `key`, unless the artboard changed or left meanwhile. */
  private async showKept(slot: ArtboardSlot, key: string, content: number): Promise<boolean> {
    const box = slot.box
    const image = await this.host.thumbnails?.get(key).catch(() => null)
    const bitmap = image ? await createImageBitmap(image).catch(() => null) : null
    if (!bitmap || !box) return false
    if (this.host.destroyed() || this.slots.get(slot.id) !== slot || slot.content !== content) {
      bitmap.close()
      return false
    }
    this.show(slot, { content, kept: true, scale: bitmap.width / box.width }, bitmap)
    if (slot.live && slot.target === 'pictured') this.host.changed()
    return true
  }

  /** A picture of an artboard: from its display list, else a snapshot taken in the page. */
  private async picture(slot: ArtboardSlot, scale: number): Promise<ImageBitmap | null> {
    return (await this.drawList(slot, scale)) ?? this.pagePicture(slot, scale)
  }

  /** A snapshot of an artboard taken in the page. */
  private async pagePicture(slot: ArtboardSlot, scale: number): Promise<ImageBitmap | null> {
    const source = this.host.snapshotSource(slot.id)
    const clips = readClipFrames(source.graph, [source.graph.getNode(slot.id)])
    if (clips) await clips
    const image = snapshotImage(source, scale, this.embeddedFonts, this.host.ownerDocument)
    if (!image) return null
    // A page drawn from its code may lay a photo out at its own size, which must then stay.
    if (slot.box && !image.window && scale <= thumbnailScale(slot.box))
      image.svg = await withSmallPhotos(image.svg, source.graph, slot.id)
    return rasterizeSnapshot(image)
  }

  private async takeSnapshot(slot: ArtboardSlot, scale: number): Promise<boolean> {
    const version = slot.version
    const list = slot.list
    const drawn = await this.drawList(slot, scale)
    // Its list went, and with it the reason to picture it at this scale: the view decides again.
    if (!drawn && list && !slot.list) return false
    const bitmap = drawn ?? (await this.pagePicture(slot, scale))
    if (!bitmap) {
      // Not taken again until it changes.
      slot.failedCapture = version
      return false
    }
    // It may have left the page, or woken, meanwhile; a change since is taken next time.
    if (this.host.destroyed() || this.slots.get(slot.id) !== slot || !this.canShow(slot)) {
      bitmap.close()
      return false
    }
    if (slot.live) {
      // A live artboard to be pictured gives its iframe up for the snapshot.
      this.host.sleep(slot)
      slot.tier = 'pictured'
    }
    return slot.showSnapshot(bitmap, version, scale)
  }

  /** Takes an artboard's thumbnail. */
  private async takeThumbnail(slot: ArtboardSlot): Promise<boolean> {
    const box = slot.box
    if (!box) return false
    const version = slot.version
    const content = slot.content
    const scale = thumbnailScale(box)
    const bitmap = await this.picture(slot, scale)
    if (!bitmap) {
      slot.failedCapture = version
      return false
    }
    if (this.host.destroyed() || this.slots.get(slot.id) !== slot) {
      bitmap.close()
      return false
    }
    // Shown even when it changed since: an older picture beats an empty box until the next.
    this.show(slot, { content, kept: false, scale }, bitmap)
    // A live artboard waiting on a picture to sleep can now.
    if (slot.live && slot.target === 'pictured') this.host.changed()
    return true
  }

  /** Whether a snapshot just taken can stand in for the artboard now. */
  private canShow(slot: ArtboardSlot): boolean {
    if (!slot.live) return true
    return slot.target === 'pictured' && (this.view?.resting ?? false) && !slot.stale
  }

  /** An artboard placed on the page but never laid out, which sleeps. */
  nextUnmeasured(): string | null {
    // The artboard whose picture is due next is laid out first, so the picture shows its layout;
    // its kept thumbnail is looked up before, by its layers as the document holds them.
    const job = this.nextCapture()
    if (job?.kind === 'lookup') return null
    const next = job?.slot
    if (next) return !next.live && !next.measured ? next.id : null
    let best: ArtboardSlot | null = null
    let bestRank = Infinity
    // Laid out only once its kept thumbnail was looked up, by its layers as the file holds them.
    const looksUp = !!this.host.thumbnails
    for (const slot of this.slots.values()) {
      if (slot.live || slot.measured || (looksUp && !slot.looked)) continue
      const rank = this.view ? this.priority(slot, this.view) : 0
      if (rank < bestRank) {
        best = slot
        bestRank = rank
      }
    }
    return best?.id ?? null
  }

  private priority(slot: ArtboardSlot, view: ProjectorView): number {
    return picturePriority(slot, view, this.heading)
  }

  private nextCapture(): PictureJob | null {
    const view = this.view
    if (!view) return null
    let used = 0
    for (const slot of this.slots.values()) used += slot.snapshot?.pixels ?? 0
    const options = {
      lookups: !!this.host.thumbnails,
      lookupsReady: this.host.thumbnailContext() !== null,
      keeps: !!this.host.thumbnails?.fill,
      lists: !!this.host.thumbnails?.lists?.capture
    }
    let best: PictureJob | null = null
    let bestRank = Infinity
    for (const slot of this.slots.values()) {
      if (slot.failedCapture === slot.version) continue
      if (this.inFlight.has(slot) || this.looking.has(slot) || this.keeping.has(slot)) continue
      const job = pictureJob(slot, view, used, options)
      if (!job || !this.hasRoom(job.kind)) continue
      const rank = jobRank(job, this.priority(slot, view))
      if (rank < bestRank) {
        best = job
        bestRank = rank
      }
    }
    return best
  }
}
