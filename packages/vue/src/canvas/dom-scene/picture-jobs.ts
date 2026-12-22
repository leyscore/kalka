import type { Vector } from '@kalka/scene-graph/primitives'

import type { ArtboardSlot } from './slot'
import { snapshotScale } from './snapshot'
import { LIST_PICTURE_DRAWN_PIXELS, thumbnailScale } from './thumbnails'
import { SNAPSHOT_MAX_PIXELS, screenDistance, type TierView } from './tiers'

/** Pixels all snapshots hold together at most; farther artboards keep their thumbnail. */
const SNAPSHOT_BUDGET_PIXELS = 64 * SNAPSHOT_MAX_PIXELS

/**
 * How far the zoom can move from the one a snapshot was taken at before it is taken again: a
 * pictured artboard is on screen and must stay sharp, a far one is only seen in passing.
 */
export const SNAPSHOT_RESCALE = { pictured: 1.25, far: 2 } as const

/** How far a picture drawn from a display list may be stretched on screen: not visibly. */
const LIST_PICTURE_STRETCH = 1.03

/** A picture an artboard is due. */
export interface PictureJob {
  slot: ArtboardSlot
  /**
   * A snapshot for a tier, a thumbnail taken in the page, the thumbnail and display list kept
   * for what it draws looked up, its display list asked of the browser, or a thumbnail drawn by
   * the app to keep.
   */
  kind: 'pictured' | 'far' | 'thumbnail' | 'lookup' | 'list' | 'keep'
  scale: number
  /** Whether the view shows it, or soon may: before thumbnails taken for later. */
  urgent: boolean
}

/** What the canvas can do with thumbnails beyond taking them in the page. */
export interface PictureJobOptions {
  /** Whether thumbnails are kept between sessions, so each is looked for first. */
  lookups: boolean
  /** Whether they can be looked up yet; artboards to look up wait meanwhile. */
  lookupsReady: boolean
  /** Whether the app can draw one to keep now. */
  keeps: boolean
  /** Whether the browser can describe an artboard as a display list, which then draws it. */
  lists: boolean
}

/** Which snapshot an artboard wants: one standing in on screen, one far away, or none. */
function snapshotKind(slot: ArtboardSlot): 'pictured' | 'far' | null {
  if (slot.target === 'pictured') return 'pictured'
  return !slot.live && slot.tier === 'far' ? 'far' : null
}

/** The snapshot a slot the view wants pictured is due; `used` is what snapshots hold now. */
function snapshotJob(
  slot: ArtboardSlot,
  kind: 'pictured' | 'far',
  view: TierView & { pixelRatio: number },
  used: number
): PictureJob | null {
  const box = slot.box
  if (!box) return null
  const thumbnail = slot.thumbnail?.content === slot.content ? slot.thumbnail : null
  const maxPixels = slot.drawable ? LIST_PICTURE_DRAWN_PIXELS : SNAPSHOT_MAX_PIXELS
  const scale = snapshotScale(box, view.zoom, view.pixelRatio, maxPixels)
  const rescale = SNAPSHOT_RESCALE[kind]
  // On screen, one its budget leaves softer than that is no stand-in: the artboard was to be
  // pictured from a display list it no longer has, and wakes instead.
  if (kind === 'pictured' && scale * rescale < view.zoom * view.pixelRatio) return null
  // Where a snapshot would hold no more than the thumbnail, the thumbnail stands in.
  if (scale <= (thumbnail?.scale ?? thumbnailScale(box)) * rescale) {
    return thumbnail ? null : { slot, kind: 'thumbnail', scale, urgent: true }
  }
  const shown = slot.snapshot
  // A list draws off the page's thread, so its picture is never left softer than the screen: one
  // drawn while a zoom was still moving is drawn again where the zoom ends.
  const stretch = slot.drawable ? LIST_PICTURE_STRETCH : rescale
  const current =
    shown?.version === slot.version &&
    shown.scale * stretch >= scale &&
    shown.scale <= scale * rescale
  // Pictured artboards are on screen, which bounds what they hold together.
  const pixels = box.width * box.height * scale * scale
  const affordable = kind === 'pictured' || !!shown || used + pixels <= SNAPSHOT_BUDGET_PIXELS
  return !current && affordable ? { slot, kind, scale, urgent: true } : null
}

/** The picture a slot is due, if any; `used` is what snapshots hold together now. */
export function pictureJob(
  slot: ArtboardSlot,
  view: TierView & { pixelRatio: number },
  used: number,
  options: PictureJobOptions
): PictureJob | null {
  if (!slot.box) return null
  const current = slot.thumbnail?.content === slot.content
  const kind = snapshotKind(slot)
  // A thumbnail kept for what it draws is looked for before any picture is taken.
  // So is one for a thumbnail taken over from another canvas, to learn whether it still holds.
  if (options.lookups && !slot.looked && (!current || slot.adoptedKey !== null)) {
    return options.lookupsReady ? { slot, kind: 'lookup', scale: 0, urgent: kind !== null } : null
  }
  // A display list draws every picture of it off the page's thread, so it comes before them.
  if (options.lists && slot.key && !slot.listed) {
    return { slot, kind: 'list', scale: 0, urgent: kind !== null || !current }
  }
  const snapshot = kind ? snapshotJob(slot, kind, view, used) : null
  if (snapshot) return snapshot
  // Where the app can draw a thumbnail to keep, it draws the one shown too; else the page does.
  if (options.keeps && slot.key && !slot.kept)
    return { slot, kind: 'keep', scale: 0, urgent: false }
  return current ? null : { slot, kind: 'thumbnail', scale: 0, urgent: false }
}

/**
 * How soon an artboard's picture is wanted, lower first: on screen by distance from its middle,
 * then off it by distance from its edge, half as far ahead of a pan heading `heading`.
 */
export function picturePriority(
  slot: ArtboardSlot,
  view: TierView,
  heading: Vector | null
): number {
  const box = slot.box
  if (!box) return Infinity
  const x = (box.x + box.width / 2) * view.zoom + view.panX - view.width / 2
  const y = (box.y + box.height / 2) * view.zoom + view.panY - view.height / 2
  const distance = screenDistance(box, view)
  if (distance === 0) return Math.hypot(x, y)
  const length = Math.hypot(x, y)
  const ahead = heading && length > 0 ? Math.max(0, (x * heading.x + y * heading.y) / length) : 0
  return Math.hypot(view.width, view.height) + distance * (1 - ahead / 2)
}

/**
 * Pictures the view wants come first, then thumbnails for later: those the app draws and keeps
 * before those the page takes, which hold up the page.
 */
export function jobRank(job: PictureJob, priority: number): number {
  if (job.urgent) return priority
  if (job.kind === 'list') return 5e11 + priority
  return (job.kind === 'keep' ? 1e12 : 2e12) + priority
}
