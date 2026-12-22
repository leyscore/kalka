import { shallowRef, type ShallowRef } from 'vue'

import type { ViewportTransform } from '@kalka/core/geometry'
import type { InterVersion } from '@kalka/scene-graph'
import { computeBounds } from '@kalka/scene-graph/geometry'
import type { Rect } from '@kalka/scene-graph/primitives'
import type { ArtboardOverview } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { canvasOverview, canvasPictured, canvasUndrawn } from '@/app/presence/canvas-scene'
import {
  keepDocumentPreview,
  readDocumentPreview,
  type DocumentFileIdentity,
  type DocumentPreview,
  type PreviewArtboard
} from '@/app/storage/document-previews'
import { artboardThumbnails } from '@/app/storage/thumbnails'

/** Pixels a kept preview holds at most: about a large screen's worth. */
const PREVIEW_MAX_PIXELS = 6_000_000
/**
 * How long a shown preview waits for the canvas to draw one more artboard before it goes
 * anyway. While artboards keep being drawn it stays: gone at a fixed time, it left a document
 * of thousands of artboards mostly empty boxes for the rest of a minute.
 */
const PICTURED_TIMEOUT_MS = 10_000
/** How long a shown preview stays at most, however many artboards are still being drawn. */
const PREVIEW_TIMEOUT_MS = 120_000
/** How long an open document is watched for a first view worth keeping. */
const KEEP_TIMEOUT_MS = 180_000
const POLL_MS = 50

/** A preview on screen: its picture as a URL an image element draws. */
export interface ShownDocumentPreview {
  url: string
  fit: Rect
  bounds: Rect
  artboards: readonly PreviewArtboard[]
  inter: InterVersion
}

interface OfferedPreview {
  file: DocumentFileIdentity
  preview: Promise<DocumentPreview | null>
}

/** Where a view lies over the page: its pan in screen pixels and its zoom. */
export type PreviewView = ViewportTransform

/** Where the person moved a preview to, for the document to open at. */
const moved = new WeakMap<EditorStore, PreviewView>()
/** Documents open under their preview: the canvas follows the preview from here on. */
const opened = new WeakSet<EditorStore>()

function applyView(store: EditorStore, view: PreviewView): void {
  store.state.zoom = view.zoom
  store.state.panX = view.panX
  store.state.panY = view.panY
  store.requestRepaint()
}

/**
 * The person panned or zoomed a preview: the document opens where they left it rather than
 * fitted, and once it is open under the preview its canvas follows each move.
 */
export function movePreview(store: EditorStore, view: PreviewView): void {
  moved.set(store, view)
  if (opened.has(store)) applyView(store, view)
}

/** The artboard the person clicked in a preview, or null for the canvas around them. */
const picked = new WeakMap<EditorStore, string | null>()

function applyPick(store: EditorStore, id: string | null): void {
  if (id === null) store.clearSelection()
  else if (store.graph.getNode(id)) store.select([id])
}

/**
 * The person clicked an artboard of a preview, or beside them: the document opens with it
 * selected, and once it is open under the preview each click selects at once.
 */
export function pickInPreview(store: EditorStore, id: string | null): void {
  picked.set(store, id)
  if (opened.has(store)) applyPick(store, id)
}

/**
 * Draws an artboard of a preview from its kept display list, off the page's thread, so a
 * zoomed preview is sharp before its document is read; null where it has no list or the list
 * cannot be drawn yet, such as text in a font not loaded so far.
 */
export async function drawPreviewArtboard(
  preview: ShownDocumentPreview | null,
  artboard: PreviewArtboard,
  scale: number
): Promise<ImageBitmap | null> {
  const lists = artboardThumbnails()?.lists
  const key = artboard.list
  if (!preview || !lists || !key) return null
  try {
    const list = await lists.get(key)
    if (!list || list.unsupported.length > 0) return null
    return await lists.draw(key, list, scale, { interVersion: preview.inter })
  } catch {
    return null
  }
}

/** Previews being read for files about to open, by path. */
const offered = new Map<string, OfferedPreview>()
const shown = new WeakMap<EditorStore, ShallowRef<ShownDocumentPreview | null>>()

/** The preview a document's canvas shows in place of its artboards, while there is one. */
export function documentPreviewOf(store: EditorStore): ShallowRef<ShownDocumentPreview | null> {
  let preview = shown.get(store)
  if (!preview) {
    preview = shallowRef<ShownDocumentPreview | null>(null)
    shown.set(store, preview)
  }
  return preview
}

/**
 * Starts reading the preview kept of a file, before the file itself is read: what the document
 * showed the last time stands on screen while it is decoded again.
 */
export function offerDocumentPreview(file: DocumentFileIdentity): void {
  offered.set(file.path, { file, preview: readDocumentPreview(file) })
}

/** Shows the preview offered for `path` on the canvas of the document opening it. */
export async function showOfferedPreview(
  store: EditorStore,
  path: string | undefined
): Promise<void> {
  if (!path) return
  const preview = await offered.get(path)?.preview
  // Gone when the document finished opening first.
  if (!preview || !offered.has(path)) return
  documentPreviewOf(store).value = {
    url: URL.createObjectURL(preview.image),
    fit: preview.fit,
    bounds: preview.bounds,
    artboards: preview.artboards,
    inter: preview.inter
  }
}

/** Lets a document's preview go: its canvas shows the artboards themselves. */
export function dismissDocumentPreview(store: EditorStore): void {
  const preview = documentPreviewOf(store)
  moved.delete(store)
  picked.delete(store)
  opened.delete(store)
  if (!preview.value) return
  // The image element fades out with the URL it drew; revoked once it has.
  const { url } = preview.value
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  preview.value = null
}

/** Documents whose tab closed: nothing waits for their canvas any more. */
const closed = new WeakSet<EditorStore>()

/**
 * Stops waiting for a closed document's canvas, which never draws again: the wait kept the whole
 * document in memory for minutes.
 */
export function closeDocumentPreview(store: EditorStore): void {
  closed.add(store)
  dismissDocumentPreview(store)
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function until(test: () => boolean, timeout: number): Promise<boolean> {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (test()) return true
    await wait(POLL_MS)
  }
  return false
}

/** Waits for the canvas to draw every artboard, for as long as it keeps drawing more of them. */
async function untilPictured(store: EditorStore): Promise<void> {
  const end = Date.now() + PREVIEW_TIMEOUT_MS
  const progress = { undrawn: canvasUndrawn(store) }
  const moved = () => {
    if (closed.has(store) || canvasPictured(store) === true) return true
    const now = canvasUndrawn(store)
    return now !== null && (progress.undrawn === null || now < progress.undrawn)
  }
  while (Date.now() < end && (await until(moved, PICTURED_TIMEOUT_MS))) {
    if (closed.has(store) || canvasPictured(store) === true) return
    progress.undrawn = canvasUndrawn(store)
  }
}

/** The first picture of the page's artboards the canvas can give, while the page stays shown. */
async function firstOverview(store: EditorStore, pageId: string): Promise<ArtboardOverview | null> {
  const end = Date.now() + KEEP_TIMEOUT_MS
  while (Date.now() < end && !closed.has(store) && store.state.currentPageId === pageId) {
    const overview = canvasOverview(store, PREVIEW_MAX_PIXELS)
    if (overview) return overview
    await wait(POLL_MS * 10)
  }
  return null
}

/**
 * Once a file is open: its preview goes when the canvas has drawn every artboard, so no empty
 * box shows in between, and a file opened without one has its first view kept for next time.
 */
export async function settleDocumentPreview(
  store: EditorStore,
  path: string | undefined
): Promise<void> {
  if (!path) return
  const entry = offered.get(path)
  offered.delete(path)
  const kept = entry ? await entry.preview : null
  const pageId = store.state.currentPageId
  // The document is fitted and open under its preview: it goes where the preview was moved.
  if (documentPreviewOf(store).value) {
    opened.add(store)
    const view = moved.get(store)
    if (view) applyView(store, view)
    const pick = picked.get(store)
    if (pick) applyPick(store, pick)
  }
  try {
    await untilPictured(store)
  } finally {
    dismissDocumentPreview(store)
  }
  if (!entry || kept) return
  const picture = await firstOverview(store, pageId)
  // An edited page no longer shows the file.
  if (!picture || store.undo.canUndo) return
  const nodes = store.graph.getChildren(pageId)
  if (nodes.length === 0) return
  const image = await picture.canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
  await keepDocumentPreview(entry.file, {
    fit: computeBounds(nodes),
    bounds: picture.bounds,
    image,
    artboards: nodes.map((node) => ({
      id: node.id,
      name: node.name,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      list: picture.lists.get(node.id)
    })),
    inter: store.graph.interVersion
  })
}

/** Forgets a preview offered for a file whose opening ended without settling it. */
export function forgetOfferedPreview(path: string | undefined): void {
  if (path) offered.delete(path)
}

/** A file that failed to open leaves nothing on screen. */
export function abandonDocumentPreview(store: EditorStore, path: string | undefined): void {
  forgetOfferedPreview(path)
  dismissDocumentPreview(store)
}
