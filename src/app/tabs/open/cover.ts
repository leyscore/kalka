import { findFigThumbnailPageId } from '@kalka/core/io/formats/fig'
import { renderThumbnail } from '@kalka/core/io/formats/raster'

import type { EditorStore } from '@/app/editor/session'
import { cacheRecentFileThumbnail, loadCachedRecentFileThumbnail } from '@/app/recent-files'

/** The longest side of a cover on Home, in pixels. */
const COVER_SIZE = 512

/** Stops following each open file's Cover page. */
const followed = new WeakMap<EditorStore, () => void>()

async function drawFigCover(path: string, store: EditorStore): Promise<void> {
  if (await loadCachedRecentFileThumbnail(path)) return
  const coverId = findFigThumbnailPageId(store.graph.getPages())
  if (!coverId) return
  // The cover is drawn with Skia, which this loads unless something already did.
  const renderer = await store.loadCanvasKit()
  if (!renderer) {
    console.warn('[Recent files] No cover: the renderer is unavailable')
    return
  }
  const cover = { graph: store.graph, pageId: coverId }
  const png = renderThumbnail(renderer, cover, { width: COVER_SIZE, height: COVER_SIZE })
  if (png) await cacheRecentFileThumbnail(path, png)
  else console.warn('[Recent files] No cover: the Cover page is empty')
}

/** Draws and keeps the picture Home shows for a `.fig` file, unless one is kept already. */
export function keepFigCover(path: string, store: EditorStore): void {
  drawFigCover(path, store).catch((error: unknown) => {
    console.warn('[Recent files] Could not keep the cover', error)
  })
}

/** Draws the cover again whenever its page, whose layers load on the first visit, is shown. */
export function followFigCover(path: string, store: EditorStore): void {
  stopFollowingFigCover(store)
  const coverId = findFigThumbnailPageId(store.graph.getPages())
  if (!coverId) return
  const stop = store.onEditorEvent('page:changed', (shownId) => {
    if (shownId === coverId) keepFigCover(path, store)
  })
  followed.set(store, stop)
}

export function stopFollowingFigCover(store: EditorStore): void {
  followed.get(store)?.()
  followed.delete(store)
}
