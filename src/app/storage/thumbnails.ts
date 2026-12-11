import type { DBSchema } from 'idb'

import type { ThumbnailCache } from '@kalka/vue'

import { domRasterize } from '@/app/document/export/dom-raster'
import { appPreferences } from '@/app/settings/preferences/store'
import { createDisplayListSource } from '@/app/storage/display-lists'
import {
  APP_DATABASE_NAMES,
  binaryStorage,
  connectAppDatabase,
  defineAppDatabase,
  readStoredBinary,
  type AppDatabase,
  type StoredBinary
} from '@/app/storage/idb'
import { isTauri } from '@/app/tauri/env'

/** Thumbnails kept at most: those used longest ago go first. */
export const THUMBNAIL_CACHE_ENTRIES = 4000
/** Writes between two checks of how many thumbnails are kept. */
const PRUNE_EVERY = 200
/** How old a thumbnail's last use may be before a read dates it again. */
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000

interface ThumbnailRow {
  key: string
  image: StoredBinary
  usedAt: number
}

interface ThumbnailDatabase extends DBSchema {
  thumbnails: {
    key: string
    value: ThumbnailRow
    indexes: { usedAt: number }
  }
}

const thumbnailDatabase = defineAppDatabase<ThumbnailDatabase>({
  name: APP_DATABASE_NAMES.thumbnails,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (database.objectStoreNames.contains('thumbnails')) return
      const store = database.createObjectStore('thumbnails', { keyPath: 'key' })
      store.createIndex('usedAt', 'usedAt')
    }
  }
})

/**
 * The canvas's artboard thumbnails, kept in IndexedDB, on disk in the app's profile, at most
 * {@link THUMBNAIL_CACHE_ENTRIES}. A thumbnail is keyed by what it draws, so it never shows a
 * stale picture and two documents drawing the same artboard share it. The desktop app draws
 * them in a hidden window, as an image export, off the page's thread; a snapshot taken in the
 * page cannot be read back, so the web app keeps none.
 */
export function createThumbnailCache(
  maxEntries = THUMBNAIL_CACHE_ENTRIES,
  options: { lists: () => boolean } = { lists: () => true }
): ThumbnailCache | undefined {
  if (typeof indexedDB === 'undefined') return undefined
  const database: AppDatabase<ThumbnailDatabase> = connectAppDatabase(thumbnailDatabase)
  let writes = 0

  async function prune(): Promise<void> {
    const db = await database.open()
    const excess = (await db.count('thumbnails')) - maxEntries
    if (excess <= 0) return
    const transaction = db.transaction('thumbnails', 'readwrite')
    let cursor = await transaction.store.index('usedAt').openCursor()
    // A tenth more than the excess goes, so the next writes do not prune again at once.
    for (let left = excess + Math.ceil(maxEntries / 10); cursor && left > 0; left--) {
      await cursor.delete()
      cursor = await cursor.continue()
    }
    await transaction.done
  }

  async function put(key: string, bytes: Uint8Array): Promise<void> {
    const store = await binaryStorage()
    const db = await database.open()
    await db.put('thumbnails', { key, image: store(bytes), usedAt: Date.now() })
    if (++writes % PRUNE_EVERY === 0) await prune()
  }

  /** Reads asked for in the same turn, served by one transaction: a page opens many at once. */
  let pending: { key: string; resolve: (image: Blob | null) => void }[] = []

  async function readPending(): Promise<void> {
    const batch = pending
    pending = []
    try {
      const db = await database.open()
      const transaction = db.transaction('thumbnails')
      const rows = await Promise.all(batch.map(({ key }) => transaction.store.get(key)))
      const now = Date.now()
      const stale = rows.filter((row) => row && now - row.usedAt > TOUCH_AFTER_MS)
      for (const [index, row] of rows.entries()) {
        const bytes = row ? await readStoredBinary(row.image) : null
        batch[index].resolve(
          bytes ? new Blob([new Uint8Array(bytes)], { type: 'image/png' }) : null
        )
      }
      if (stale.length > 0) void touch(stale)
    } catch {
      for (const { resolve } of batch) resolve(null)
    }
  }

  async function touch(rows: (ThumbnailRow | undefined)[]): Promise<void> {
    const db = await database.open()
    const transaction = db.transaction('thumbnails', 'readwrite')
    const now = Date.now()
    for (const row of rows) if (row) void transaction.store.put({ ...row, usedAt: now })
    await transaction.done
  }

  const lists = createDisplayListSource()
  const cache: ThumbnailCache = {
    get(key) {
      return new Promise((resolve) => {
        if (pending.length === 0) setTimeout(() => void readPending(), 0)
        pending.push({ key, resolve })
      })
    },
    keep(key, bitmap) {
      // Copied now, while the bitmap is the caller's; encoded off the page's thread.
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
      void canvas
        .convertToBlob({ type: 'image/png' })
        .then(async (blob) => put(key, new Uint8Array(await blob.arrayBuffer())))
        .catch((error: unknown) => {
          console.warn('[thumbnails] A thumbnail could not be kept.', error)
        })
    },
    parked: new WeakMap(),
    // Read each time a picture is due, so the setting applies without a reload.
    get lists() {
      return options.lists() ? lists : undefined
    }
  }
  if (!isTauri()) return cache
  cache.fill = async (key, graph, artboardId, scale) => {
    const node = graph.getNode(artboardId)
    if (!node?.parentId) return false
    const bytes = await domRasterize({
      graph,
      pageId: node.parentId,
      nodeIds: [artboardId],
      scale,
      format: 'PNG'
    })
    if (!bytes) return false
    await put(key, bytes)
    return true
  }
  return cache
}

let shared: ThumbnailCache | undefined
let created = false

/** The app's one thumbnail cache, shared by every canvas. */
export function artboardThumbnails(): ThumbnailCache | undefined {
  if (!created) {
    created = true
    shared = createThumbnailCache(THUMBNAIL_CACHE_ENTRIES, {
      lists: () => appPreferences.value.rendering.instantPreviews
    })
  }
  return shared
}
