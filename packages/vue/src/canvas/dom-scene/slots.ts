import type { SceneGraph } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { ArtboardSlot } from './slot'
import {
  EmbeddedFonts,
  rasterizeSnapshot,
  snapshotImage,
  snapshotScale,
  type SnapshotSource
} from './snapshot'
import { thumbnailScale } from './thumbnails'
import {
  SNAPSHOT_MAX_PIXELS,
  artboardTier,
  isLive,
  rank,
  screenDistance,
  wakesDuringGesture,
  type ArtboardTier,
  type TierView
} from './tiers'

/** Artboards woken in one frame at most, so a zoom out that shows many spreads the work. */
const WAKES_PER_FRAME = 2
/** Artboards put to sleep in one frame at most. */
const SLEEPS_PER_FRAME = 4
/** Pixels all snapshots hold together at most; farther artboards keep their placeholder. */
const SNAPSHOT_BUDGET_PIXELS = 32 * SNAPSHOT_MAX_PIXELS
/**
 * How far the zoom can move from the one a snapshot was taken at before it is taken again: a
 * pictured artboard is on screen and must stay sharp, a far one is only seen in passing.
 */
const SNAPSHOT_RESCALE = { pictured: 1.25, far: 2 } as const
/**
 * Snapshots and thumbnails taken at once at most. Building one runs on the main thread; drawing
 * and encoding it do not, so a few in flight keep the browser busy while the page stays free.
 */
const CAPTURES_IN_FLIGHT = 4

/** A picture an artboard is due: a snapshot at a scale, or its thumbnail. */
interface CaptureJob {
  slot: ArtboardSlot
  kind: 'pictured' | 'far' | 'thumbnail'
  scale: number
  /** Whether the view shows it, or soon may: before thumbnails taken for later. */
  urgent: boolean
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
   * Whether the artboard holds what the user works on, such as the selection: it stays live
   * where it would be pictured, so a gesture on it draws as it goes.
   */
  isActive(artboardId: string): boolean
  /** Asks for an artboard's layout to be read on the next frame. */
  reflow(artboardId: string): void
  /** Asks for a frame: a feature waits on a tier change. */
  changed(): void
  /** What a snapshot of the artboard is drawn from. */
  snapshotSource(artboardId: string): SnapshotSource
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
  /** Artboards whose picture is being taken. */
  private readonly inFlight = new Set<ArtboardSlot>()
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

  /** The tier the view asks for; something reading or editing its DOM keeps it live. */
  targetTier(slot: ArtboardSlot): ArtboardTier {
    const view = this.view
    let tier: ArtboardTier =
      view && slot.box ? artboardTier(slot.box, view, slot.tier, view.pixelRatio) : 'visible'
    const held = slot.retained > 0 || this.host.holdsLock(slot.id)
    if (tier === 'pictured' && (held || this.host.isActive(slot.id))) tier = 'visible'
    if (held && rank(tier) > rank('near')) tier = 'near'
    return tier
  }

  /**
   * Moves artboards to the tiers the view asks for. Painting stops and starts at once; waking
   * and sleeping wait for the view to rest, a few artboards a frame. True while some are left.
   */
  apply(): boolean {
    const view = this.view
    if (!view) return false
    const budget = { wakes: WAKES_PER_FRAME, sleeps: SLEEPS_PER_FRAME }
    let left = false
    for (const slot of this.slots.values()) {
      let target = this.targetTier(slot)
      // A zoom in on a pictured artboard draws it sharp as it goes, from its iframe.
      const urgent =
        !view.resting && wakesDuringGesture(slot.tier, target, this.stretch(slot, view))
      if (urgent) target = 'visible'
      slot.target = target
      if (isLive(target)) left = !this.keepLive(slot, target, view, budget, urgent) || left
      else left = !this.letSleep(slot, target, view, budget) || left
    }
    return left
  }

  /** How many times the view's zoom blows up the picture a slot shows; 1 without one. */
  private stretch(slot: ArtboardSlot, view: ProjectorView): number {
    const scale = slot.shownScale
    if (scale === null) return 1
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
    if (!slot.box || thumbnail?.version !== slot.version) return false
    const scale = snapshotScale(slot.box, view.zoom, view.pixelRatio)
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
    if (this.sleepsOnThumbnail(slot, target, view, budget)) return true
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

  /** Puts a live artboard to be pictured to sleep at once when its thumbnail pictures it as well. */
  private sleepsOnThumbnail(
    slot: ArtboardSlot,
    target: ArtboardTier,
    view: ProjectorView,
    budget: { sleeps: number }
  ): boolean {
    if (!slot.live || target !== 'pictured' || !view.resting || budget.sleeps <= 0) return false
    if (slot.stale || this.host.holdsLock(slot.id)) return false
    if (!this.thumbnailSuffices(slot, view, 'pictured')) return false
    budget.sleeps--
    this.host.sleep(slot)
    slot.tier = 'pictured'
    slot.applyVisibility()
    return true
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
    return this.inFlight.size < CAPTURES_IN_FLIGHT && this.nextCapture() !== null
  }

  /**
   * Starts the picture due next, those the view shows first, nearest its middle first; resolves
   * with whether one was shown. Building it runs before the first wait; drawing it does not.
   */
  async captureNext(): Promise<boolean> {
    if (this.inFlight.size >= CAPTURES_IN_FLIGHT) return false
    const job = this.nextCapture()
    if (!job) return false
    this.inFlight.add(job.slot)
    try {
      return job.kind === 'thumbnail'
        ? await this.takeThumbnail(job.slot)
        : await this.takeSnapshot(job.slot, job.scale)
    } finally {
      this.inFlight.delete(job.slot)
    }
  }

  private async takeSnapshot(slot: ArtboardSlot, scale: number): Promise<boolean> {
    const version = slot.version
    const image = snapshotImage(
      this.host.snapshotSource(slot.id),
      scale,
      this.embeddedFonts,
      this.host.ownerDocument
    )
    const bitmap = image ? await rasterizeSnapshot(image) : null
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
    const scale = thumbnailScale(box)
    const image = snapshotImage(
      this.host.snapshotSource(slot.id),
      scale,
      this.embeddedFonts,
      this.host.ownerDocument
    )
    const bitmap = image ? await rasterizeSnapshot(image) : null
    if (!bitmap) {
      slot.failedCapture = version
      return false
    }
    if (this.host.destroyed() || this.slots.get(slot.id) !== slot) {
      bitmap.close()
      return false
    }
    // Shown even when it changed since: an older picture beats an empty box until the next.
    slot.setThumbnail({ version, scale, bitmap })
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
    // The artboard whose picture is due next is laid out first, so the picture shows its layout.
    const next = this.nextCapture()?.slot
    if (next) return !next.live && !next.measured ? next.id : null
    let best: ArtboardSlot | null = null
    let bestRank = Infinity
    for (const slot of this.slots.values()) {
      if (slot.live || slot.measured) continue
      const rank = this.view ? this.priority(slot, this.view) : 0
      if (rank < bestRank) {
        best = slot
        bestRank = rank
      }
    }
    return best?.id ?? null
  }

  /** Which snapshot an artboard wants: one standing in on screen, one far away, or none. */
  private snapshotKind(slot: ArtboardSlot): 'pictured' | 'far' | null {
    if (slot.target === 'pictured') return 'pictured'
    return !slot.live && slot.tier === 'far' ? 'far' : null
  }

  /** The picture a slot is due, if any; `used` is what snapshots hold together now. */
  private captureFor(slot: ArtboardSlot, view: ProjectorView, used: number): CaptureJob | null {
    const box = slot.box
    if (!box) return null
    const thumbnailCurrent = slot.thumbnail?.version === slot.version
    const kind = this.snapshotKind(slot)
    if (kind) {
      const scale = snapshotScale(box, view.zoom, view.pixelRatio)
      const rescale = SNAPSHOT_RESCALE[kind]
      // Where a snapshot would hold no more than the thumbnail, the thumbnail stands in.
      if (scale <= thumbnailScale(box) * rescale) {
        return thumbnailCurrent ? null : { slot, kind: 'thumbnail', scale, urgent: true }
      }
      const shown = slot.snapshot
      const current =
        shown?.version === slot.version &&
        shown.scale * rescale >= scale &&
        shown.scale <= scale * rescale
      // Pictured artboards are on screen, which bounds what they hold together.
      const pixels = box.width * box.height * scale * scale
      const affordable = kind === 'pictured' || !!shown || used + pixels <= SNAPSHOT_BUDGET_PIXELS
      if (!current && affordable) return { slot, kind, scale, urgent: true }
    }
    return thumbnailCurrent ? null : { slot, kind: 'thumbnail', scale: 0, urgent: false }
  }

  /**
   * How soon an artboard's picture is wanted, lower first: on screen by distance from its
   * middle, then off it by distance from its edge, half as far ahead of a pan.
   */
  private priority(slot: ArtboardSlot, view: ProjectorView): number {
    const box = slot.box
    if (!box) return Infinity
    const x = (box.x + box.width / 2) * view.zoom + view.panX - view.width / 2
    const y = (box.y + box.height / 2) * view.zoom + view.panY - view.height / 2
    const distance = screenDistance(box, view)
    if (distance === 0) return Math.hypot(x, y)
    const heading = this.heading
    const length = Math.hypot(x, y)
    const ahead = heading && length > 0 ? Math.max(0, (x * heading.x + y * heading.y) / length) : 0
    return Math.hypot(view.width, view.height) + distance * (1 - ahead / 2)
  }

  private nextCapture(): CaptureJob | null {
    const view = this.view
    if (!view) return null
    let used = 0
    for (const slot of this.slots.values()) used += slot.snapshot?.pixels ?? 0
    let best: CaptureJob | null = null
    let bestRank = Infinity
    for (const slot of this.slots.values()) {
      if (this.inFlight.has(slot) || slot.failedCapture === slot.version) continue
      const job = this.captureFor(slot, view, used)
      if (!job) continue
      // Pictures the view wants come before thumbnails kept for later.
      const rank = (job.urgent ? 0 : 1e12) + this.priority(slot, view)
      if (rank < bestRank) {
        best = job
        bestRank = rank
      }
    }
    return best
  }
}
