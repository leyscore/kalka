import type { DBSchema } from 'idb'

import {
  DISPLAY_LIST_STYLES,
  DISPLAY_LIST_VERSION,
  DisplayListRenderer,
  displayListFromSnapshot,
  MACOS_TEXT_DILATION,
  parseCapturedSnapshot,
  type DisplayFontFile,
  type DisplayList
} from '@kalka/core/display-list'
import { fontManager, type BrowserFontFace } from '@kalka/core/text'
import type { SceneGraph } from '@kalka/scene-graph'
import { rasterDocument, type DisplayListSource } from '@kalka/vue'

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

/** Display lists kept at most: those used longest ago go first. */
export const DISPLAY_LIST_CACHE_ENTRIES = 4000
/** Writes between two checks of how many lists are kept. */
const PRUNE_EVERY = 200

interface DisplayListRow {
  key: string
  list: DisplayList
  usedAt: number
}

/** An image lists draw, kept once under a digest of its address however many lists name it. */
interface DisplayImageRow {
  key: string
  bytes: StoredBinary
  usedAt: number
}

interface DisplayListDatabase extends DBSchema {
  lists: {
    key: string
    value: DisplayListRow
    indexes: { usedAt: number }
  }
  images: {
    key: string
    value: DisplayImageRow
    indexes: { usedAt: number }
  }
}

const displayListDatabase = defineAppDatabase<DisplayListDatabase>({
  name: APP_DATABASE_NAMES.displayLists,
  version: 2,
  callbacks: {
    upgrade(database) {
      if (!database.objectStoreNames.contains('lists')) {
        const store = database.createObjectStore('lists', { keyPath: 'key' })
        store.createIndex('usedAt', 'usedAt')
      }
      if (!database.objectStoreNames.contains('images')) {
        const store = database.createObjectStore('images', { keyPath: 'key' })
        store.createIndex('usedAt', 'usedAt')
      }
    }
  }
})

/** The address a list names a kept image by, in place of the image inlined in its own. */
const KEPT_IMAGE = 'kalka-image:'
/** Images kept at most: those used longest ago go first, and the lists naming them are taken again. */
export const DISPLAY_IMAGE_CACHE_ENTRIES = 2000

function hexOf(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** A font the browser was handed, as a display list's text is drawn with it. */
function fontFile(face: BrowserFontFace): DisplayFontFile {
  const [lightest, boldest = lightest] = face.weight.split(/\s+/).map(Number)
  return {
    family: face.family,
    weight: lightest === boldest ? lightest || 400 : [lightest, boldest],
    italic: face.style === 'italic',
    data: face.data,
    unicodeRange: face.unicodeRange
  }
}

/** Where the CanvasKit binary is served, as the app's own CanvasKit finds it. */
function canvasKitURL(): string {
  const base = import.meta.env.BASE_URL
  return new URL(`${base === '/' ? '' : base.replace(/\/$/, '')}/canvaskit.wasm`, location.href)
    .href
}

/**
 * The canvas's display lists: what the browser painted for each artboard, kept in IndexedDB by
 * what the artboard draws, and replayed by CanvasKit in a worker at any zoom. The desktop app
 * has Chromium describe an artboard in a hidden window, as an image export draws one; the web
 * app has no such window, so it keeps none.
 */
export function createDisplayListSource(
  maxEntries = DISPLAY_LIST_CACHE_ENTRIES
): DisplayListSource | undefined {
  if (typeof indexedDB === 'undefined' || typeof Worker === 'undefined') return undefined
  const database: AppDatabase<DisplayListDatabase> = connectAppDatabase(displayListDatabase)
  /** A renderer for each Inter the documents use: both are named Inter, with different files. */
  const renderers = new Map<SceneGraph['interVersion'], DisplayListRenderer>()
  let writes = 0

  function renderer(graph: Pick<SceneGraph, 'interVersion'>): DisplayListRenderer {
    let drawer = renderers.get(graph.interVersion)
    if (!drawer) {
      drawer = new DisplayListRenderer({
        wasmURL: canvasKitURL(),
        textDilation: navigator.platform.includes('Mac') ? MACOS_TEXT_DILATION : 0
      })
      renderers.set(graph.interVersion, drawer)
    }
    // Sent once each: the renderer knows the buffers it was given.
    for (const face of fontManager.browserFacesFor(graph.interVersion))
      drawer.addFont(fontFile(face))
    return drawer
  }

  async function prune(): Promise<void> {
    const db = await database.open()
    const excess = (await db.count('lists')) - maxEntries
    if (excess <= 0) return
    const transaction = db.transaction('lists', 'readwrite')
    let cursor = await transaction.store.index('usedAt').openCursor()
    for (let left = excess + Math.ceil(maxEntries / 10); cursor && left > 0; left--) {
      await cursor.delete()
      cursor = await cursor.continue()
    }
    await transaction.done
  }

  async function put(key: string, list: DisplayList): Promise<void> {
    const db = await database.open()
    await db.put('lists', { key, list, usedAt: Date.now() })
    if (++writes % PRUNE_EVERY === 0) await prune()
  }

  /** The kept address of each inlined image seen, so one photo on many artboards is read once. */
  const keptAddresses = new Map<string, Promise<string | null>>()
  let imageWrites = 0

  async function pruneImages(): Promise<void> {
    const db = await database.open()
    const excess = (await db.count('images')) - DISPLAY_IMAGE_CACHE_ENTRIES
    if (excess <= 0) return
    const transaction = db.transaction('images', 'readwrite')
    let cursor = await transaction.store.index('usedAt').openCursor()
    for (let left = excess + DISPLAY_IMAGE_CACHE_ENTRIES / 10; cursor && left > 0; left--) {
      await cursor.delete()
      cursor = await cursor.continue()
    }
    await transaction.done
  }

  /** Keeps an inlined image once, under a digest of its address; null when it cannot be read. */
  function keepImage(source: string): Promise<string | null> {
    let kept = keptAddresses.get(source)
    if (!kept) {
      kept = (async () => {
        const bytes = new Uint8Array(await (await fetch(source)).arrayBuffer())
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
        const address = KEPT_IMAGE + hexOf(digest)
        const store = await binaryStorage()
        const db = await database.open()
        if (!(await db.getKey('images', address))) {
          await db.put('images', { key: address, bytes: store(bytes), usedAt: Date.now() })
          if (++imageWrites % PRUNE_EVERY === 0) await pruneImages()
        }
        return address
      })().catch(() => null)
      keptAddresses.set(source, kept)
    }
    return kept
  }

  /**
   * The list naming its inlined images by where they are kept: a photo is megabytes of address,
   * which every list of an artboard showing it would otherwise carry, in memory and on disk.
   */
  async function withKeptImages(list: DisplayList): Promise<DisplayList> {
    if (!list.images.some((source) => source.startsWith('data:'))) return list
    const images = await Promise.all(
      list.images.map(async (source) =>
        source.startsWith('data:') ? ((await keepImage(source)) ?? source) : source
      )
    )
    return { ...list, images }
  }

  /** Hands a renderer the kept images a list names; false when one is no longer kept. */
  async function sendImages(drawer: DisplayListRenderer, list: DisplayList): Promise<boolean> {
    for (const source of list.images) {
      if (!source.startsWith(KEPT_IMAGE) || drawer.hasImage(source)) continue
      const db = await database.open()
      const bytes = await readStoredBinary((await db.get('images', source))?.bytes)
      if (!bytes) return false
      drawer.addImage(source, bytes)
    }
    return true
  }

  /** Reads asked for in the same turn, served by one transaction: a page opens many at once. */
  let pending: { key: string; resolve: (list: DisplayList | null) => void }[] = []

  async function readPending(): Promise<void> {
    const batch = pending
    pending = []
    try {
      const db = await database.open()
      const transaction = db.transaction('lists')
      const rows = await Promise.all(batch.map(({ key }) => transaction.store.get(key)))
      for (const [index, row] of rows.entries()) {
        // One written by another version of the format is taken again.
        const list = row?.list.version === DISPLAY_LIST_VERSION ? row.list : null
        // One kept with its images inlined is kept again without them, once.
        const kept = list ? await withKeptImages(list) : null
        if (kept && kept !== list) void put(batch[index].key, kept).catch(() => undefined)
        batch[index].resolve(kept)
      }
    } catch {
      for (const { resolve } of batch) resolve(null)
    }
  }

  const source: DisplayListSource = {
    get(key) {
      return new Promise((resolve) => {
        if (pending.length === 0) setTimeout(() => void readPending(), 0)
        pending.push({ key, resolve })
      })
    },
    async draw(key, list, scale, graph) {
      const drawer = renderer(graph)
      if (!(await sendImages(drawer, list))) {
        // An image it names is gone: the list is taken again the next time.
        void database
          .open()
          .then((db) => db.delete('lists', key))
          .catch(() => undefined)
        return null
      }
      const drawn = await drawer.draw(key, list, scale)
      return drawn.bitmap
    }
  }
  if (!isTauri()) return source
  /** The key the desktop keeps each font file under, a digest of its bytes, taken once. */
  const fontKeys = new WeakMap<ArrayBuffer, Promise<string | null>>()

  function fontKey(face: BrowserFontFace): Promise<string | null> {
    let key = fontKeys.get(face.data)
    if (!key) {
      key = (async () => {
        const digest = await crypto.subtle.digest('SHA-256', face.data)
        const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
        const name = hex.join('').slice(0, 40)
        const { invoke } = await import('@tauri-apps/api/core')
        const kept = await invoke<boolean>('register_page_font', {
          key: name,
          data: new Uint8Array(face.data)
        })
        return kept ? name : null
      })().catch(() => null)
      fontKeys.set(face.data, key)
    }
    return key
  }

  source.capture = async (key, graph, artboardId) => {
    // The page names its fonts; the desktop reads their files from where it keeps them, so
    // hundreds of pages do not each carry megabytes of fonts.
    const page = rasterDocument(graph, [artboardId], [], document)
    if (!page) return null
    const fonts = []
    for (const face of fontManager.browserFacesFor(graph.interVersion)) {
      if (!page.html.includes(face.family)) continue
      const fontKeyOf = await fontKey(face)
      if (!fontKeyOf) return null
      fonts.push({
        key: fontKeyOf,
        family: face.family,
        weight: face.weight,
        style: face.style,
        unicodeRange: face.unicodeRange
      })
    }
    const { invoke } = await import('@tauri-apps/api/core')
    const answer = await invoke('snapshot_html_page', {
      request: {
        html: page.html,
        width: page.width,
        height: page.height,
        styles: [...DISPLAY_LIST_STYLES],
        fonts
      }
    })
    const snapshot = parseCapturedSnapshot(answer)
    if (!snapshot) return null
    const list = await withKeptImages(
      displayListFromSnapshot(snapshot, { width: page.width, height: page.height })
    )
    await put(key, list)
    return list
  }
  return source
}
