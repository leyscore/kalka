import { omit } from 'es-toolkit'

import type { DisplayList } from '@kalka/core/display-list'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/**
 * Pixels a thumbnail holds at most: about 181 by 181, 128 KiB. Every artboard keeps one while it
 * is on the page, so none draws as an empty box while its snapshot or iframe is on its way.
 * One taken in the page stays in memory: a snapshot draws HTML through an SVG `foreignObject`,
 * which taints what it is drawn into, so its pixels cannot be read back to be kept on disk.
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
  /** The artboard's content version it shows, {@link ArtboardSlot.content}. */
  content: number
  /** Whether it was kept from an earlier session, rather than taken in the page. */
  kept: boolean
  /** Device pixels per canvas unit. */
  scale: number
  /** Its pixels, in the canvas that shows them: a large document holds thousands of these. */
  canvas: HTMLCanvasElement
}

/** Pixels all thumbnails of a page hold together before each gives some up: 64 MiB. */
const THUMBNAILS_BUDGET_PIXELS = 16_777_216

/**
 * Pixels each thumbnail of a page of `artboards` holds at most. One kept on disk has 384 on its
 * longest side, which a page of thousands would hold most of a gigabyte of: there, each comes
 * down to what a thumbnail taken in the page has.
 */
export function thumbnailRoom(artboards: number): number {
  return Math.max(THUMBNAIL_MAX_PIXELS, THUMBNAILS_BUDGET_PIXELS / Math.max(1, artboards))
}

/**
 * A thumbnail as an artboard keeps it, of at most `maxPixels`, from the bitmap it was taken as,
 * which is closed: its pixels are held once, not by the bitmap and by the canvas showing it.
 */
export function keptThumbnail(
  taken: Omit<ArtboardThumbnail, 'canvas'>,
  bitmap: ImageBitmap,
  maxPixels: number,
  owner: Document
): ArtboardThumbnail {
  const { width, height } = bitmap
  const shrink = Math.min(1, Math.sqrt(maxPixels / (width * height)))
  const canvas = owner.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * shrink))
  canvas.height = Math.max(1, Math.round(height * shrink))
  const context = canvas.getContext('2d')
  if (context) context.imageSmoothingQuality = 'high'
  context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { ...taken, scale: taken.scale * shrink, canvas }
}

/** Lets a canvas's pixels go now, rather than when the garbage collector finds it. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

/**
 * Bumped whenever what a kept thumbnail draws for the same layers changes, such as the
 * projection or the snapshot's markup, so those kept by an earlier version are not shown.
 */
const THUMBNAIL_FORMAT = 2

/**
 * Thumbnails kept between sessions, by the key {@link thumbnailKey} gives what an artboard draws,
 * so a document opened again shows every artboard at once. The pixels of a snapshot taken in the
 * page cannot be read back, so the app draws the kept ones itself, where it can.
 */
export interface ThumbnailCache {
  get(key: string): Promise<Blob | null>
  /**
   * Draws the artboard as the canvas does, `scale` device pixels per canvas unit, and keeps it
   * under `key`; false where it could not. Absent where the app cannot draw one, as on the web.
   */
  fill?(key: string, graph: SceneGraph, artboardId: string, scale: number): Promise<boolean>
  /** Keeps a thumbnail the canvas drew itself under `key`; the bitmap is read before it returns. */
  keep?(key: string, bitmap: ImageBitmap): void
  /** Where display lists are kept and drawn, where the app has them. */
  lists?: DisplayListSource
  /**
   * Thumbnails a canvas held when it went, for the canvas that takes its place: the app shows a
   * document in another canvas when its layout changes, and the artboards must not go blank.
   */
  parked?: ParkedThumbnails
}

/** A thumbnail left by a canvas that went, with the key of what it draws. */
export interface ParkedThumbnail {
  key: string
  kept: boolean
  scale: number
  canvas: HTMLCanvasElement
}

/** Parked thumbnails by document and artboard; they go with the document. */
export type ParkedThumbnails = WeakMap<SceneGraph, Map<string, ParkedThumbnail>>

/**
 * Pixels a picture drawn from a display list holds at most: a list draws sharp at any zoom off
 * the page's thread, so an artboard on screen is pictured from it far past where a snapshot
 * taken in the page stands in.
 */
export const LIST_PICTURE_MAX_PIXELS = 4_194_304
/**
 * Pixels one such picture is drawn with at most: an artboard stays pictured half again past
 * {@link LIST_PICTURE_MAX_PIXELS} so a zoom does not flip it, and its picture is sharp there too.
 */
export const LIST_PICTURE_DRAWN_PIXELS = LIST_PICTURE_MAX_PIXELS * 1.5

/**
 * Display lists of artboards, by the key {@link thumbnailKey} gives what an artboard draws: what
 * the browser painted for it, replayed at any zoom without a document.
 */
export interface DisplayListSource {
  /** The list kept for `key`, if any. */
  get(key: string): Promise<DisplayList | null>
  /**
   * Has the browser lay the artboard out and describe what it painted, and keeps that under
   * `key`; null where it could not. Absent where the app cannot, as on the web.
   */
  capture?(key: string, graph: SceneGraph, artboardId: string): Promise<DisplayList | null>
  /**
   * Draws a list at `scale` device pixels per canvas unit, off the page's thread; null when it
   * cannot be drawn as the browser drew it, such as text in a font the app has no file for.
   */
  draw(
    key: string,
    list: DisplayList,
    scale: number,
    /** Which Inter the list's text is set in: a document's graph, or what a preview kept of it. */
    fonts: Pick<SceneGraph, 'interVersion'>
  ): Promise<ImageBitmap | null>
}

/** Device pixels per canvas unit of a kept thumbnail: 384 pixels on its longest side. */
export function keptThumbnailScale(box: { width: number; height: number }): number {
  const side = Math.max(box.width, box.height)
  return side > 0 ? Math.min(1, 384 / side) : 1
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

/**
 * Layers hashed together at most. An artboard of a hundred thousand, taken whole, filled the
 * memory of the page and stopped it.
 */
const KEYED_AT_ONCE = 2000

/**
 * Layers read and written out in one task. An artboard of a thousand took 65 ms in one go, which
 * dropped the first frames of a drag that began while the page took its thumbnails.
 */
const READ_IN_A_TASK = 100

/**
 * What a layer holds that the page never draws from: the file's own record of it, kept to write
 * the file back, and glyph outlines the file drew its text with. Together they were most of a
 * megabyte an artboard, hashed for each one a document opened.
 */
const UNDRAWN: (keyof SceneNode)[] = ['source', 'derivedTextGlyphs']

/**
 * A key for what an artboard draws: a hash of what its layers draw from, as the document holds
 * them. Taken
 * before the artboard is laid out, so the same file gives the same keys each time it opens. Two
 * artboards that draw the same share a key. Null where the page has no digests.
 */
export async function thumbnailKey(
  graph: SceneGraph,
  nodeId: string,
  /** What else changes how its layers draw, such as the variables' values. */
  context: string
): Promise<string | null> {
  // Pages served over plain HTTP have none.
  if (!globalThis.isSecureContext) return null
  if (!graph.hasNode(nodeId)) return null
  const ids = [nodeId, ...graph.idsInside(nodeId)]
  const head = `${THUMBNAIL_FORMAT}\n${context}\n`
  const digests: string[] = []
  let layers: string[] = []
  for (let start = 0; start < ids.length; start += READ_IN_A_TASK) {
    // A layer read stays in memory until the task that read it ends.
    if (start > 0) await nextTask()
    for (const id of ids.slice(start, start + READ_IN_A_TASK)) {
      const node = graph.getNode(id)
      if (!node) continue
      // Where an artboard lies on the page changes nothing it draws.
      const undrawn = id === nodeId ? [...UNDRAWN, 'x' as const, 'y' as const] : UNDRAWN
      layers.push(JSON.stringify(omit(node, undrawn)))
    }
    const read = start + READ_IN_A_TASK
    if (read % KEYED_AT_ONCE === 0 || read >= ids.length) {
      digests.push(await sha256(`${head}[${layers.join(',')}]`))
      layers = []
    }
  }
  return digests.length > 1 ? sha256(head + digests.join('\n')) : digests[0]
}
