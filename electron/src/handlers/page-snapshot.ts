import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { app, type BrowserWindow } from 'electron'

import { hiddenWindow, windowHeight } from './raster'

/** The widest list of computed styles a snapshot may ask for. */
const MAX_STYLES = 200
const STYLE_NAME = /^-?[a-z][a-z-]*$/
/** Hidden windows kept to lay pages out, each one page at a time. */
const POOL_SIZE = 3
/** How long the windows are kept once the last page was laid out. */
const POOL_IDLE_MS = 20_000
const FONT_KEY = /^[a-f0-9]{16,64}$/
const FONT_WEIGHT = /^\d{1,4}(?: \d{1,4})?$/
const FONT_STYLES: ReadonlySet<string> = new Set(['normal', 'italic'])
const UNICODE_RANGE = /^[Uu0-9A-Fa-f+\-?, ]{0,4000}$/

/** A page already written to disk, whose boxes are read once the browser laid it out. */
export interface PageSnapshotRequest {
  file: string
  width: number
  height: number
  /** The computed styles to read of each box, by CSS property name. */
  styles: string[]
}

/** A font file a page draws with, sent ahead once with `register_page_font` under its key. */
export interface PageFont {
  key: string
  family: string
  /** A weight such as `400`, or a variable font's range, such as `100 900`. */
  weight: string
  style: 'normal' | 'italic'
  unicodeRange?: string
}

/** The app's display lists: a standalone page as one HTML string, with the fonts it names. */
export type HTMLSnapshotRequest = Omit<PageSnapshotRequest, 'file'> & {
  html: string
  fonts?: PageFont[]
}

function validStyles(styles: unknown): styles is string[] {
  return (
    Array.isArray(styles) &&
    styles.length > 0 &&
    styles.length <= MAX_STYLES &&
    styles.every((name) => typeof name === 'string' && STYLE_NAME.test(name))
  )
}

/**
 * What the browser laid out for the page a window shows: every box with its bounds, the
 * computed styles asked for, its place in paint order and its lines of text, as the DevTools
 * protocol's `DOMSnapshot.captureSnapshot` gives them. The page is not painted for it.
 */
async function captureSnapshot(window: BrowserWindow, styles: string[]): Promise<unknown> {
  const protocol = window.webContents.debugger
  if (!protocol.isAttached()) protocol.attach('1.3')
  return protocol.sendCommand('DOMSnapshot.captureSnapshot', {
    computedStyles: styles,
    includePaintOrder: true,
    includeDOMRects: false
  })
}

/**
 * Lays the page out, then waits for the fonts and images that asked for: fonts load once text
 * is laid out with them, so waiting before would wait for nothing.
 */
const LAID_OUT = `(document.body && document.body.offsetHeight, document.fonts.ready)
  .then(() => Promise.all(Array.from(document.images, (image) => image.decode().catch(() => null))))
  .then(() => document.fonts.ready)
  .then(() => null)`

/**
 * A hidden window that lays pages out without painting them. An offscreen window paints sixty
 * frames a second and hands each to the main process; a snapshot reads none, yet the windows
 * held hundreds of megabytes of tiles each and the main process over a gigabyte of frames
 * while a document's artboards were read.
 */
function layoutWindow(width: number, height: number): BrowserWindow {
  const window = hiddenWindow(width, height, false)
  window.webContents.stopPainting()
  return window
}

/** Loads a page in a layout window, which a navigation may set painting again. */
async function loadUnpainted(window: BrowserWindow, file: string): Promise<void> {
  await window.loadFile(file)
  window.webContents.stopPainting()
}

/**
 * A snapshot of a page file, laid out in a window of its own that is never shown. Null when the
 * request is not one this reads.
 */
export async function snapshotPage(request: PageSnapshotRequest): Promise<unknown> {
  if (!validStyles(request.styles)) return null
  const width = Math.max(1, Math.round(Number(request.width) || 0))
  const height = Math.max(1, Math.round(Number(request.height) || 0))
  const window = layoutWindow(width, height)
  try {
    // A new window is held to the size of the screen on Linux.
    window.setContentSize(width, windowHeight(width, height))
    await loadUnpainted(window, request.file)
    await window.webContents.insertCSS('html{scrollbar-width:none}')
    await window.webContents.executeJavaScript(LAID_OUT)
    return await captureSnapshot(window, request.styles)
  } finally {
    if (window.webContents.debugger.isAttached()) window.webContents.debugger.detach()
    window.destroy()
  }
}

/** The fonts directive of a page's own policy, which names where its fonts may come from. */
const FONT_POLICY = /(<meta http-equiv="Content-Security-Policy" content="[^"]*font-src )/

/**
 * The page with its policy letting fonts come from files: an artboard's page takes fonts only
 * from its own bytes, and the fonts kept here for it are files, which it then refused and laid
 * its text out in a fallback font.
 */
function withFontFiles(html: string): string {
  return html.replace(FONT_POLICY, '$1file: ')
}

/** The folder the pool's pages and fonts are written to, made on first use. */
let workFolder: Promise<string> | null = null

function folder(): Promise<string> {
  workFolder ??= (async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kalka-snapshot-'))
    await mkdir(join(dir, 'fonts'))
    app.once('will-quit', () => void disposePageSnapshots())
    return dir
  })()
  return workFolder
}

const registeredFonts = new Set<string>()

/**
 * Keeps a font file for the pages laid out from now on, under a key that names its bytes, so a
 * page refers to it instead of carrying it. False for a key that is not one.
 */
export async function registerPageFont(key: unknown, data: unknown): Promise<boolean> {
  if (typeof key !== 'string' || !FONT_KEY.test(key)) return false
  if (registeredFonts.has(key)) return true
  if (!(data instanceof Uint8Array) && !(data instanceof ArrayBuffer)) return false
  await writeFile(join(await folder(), 'fonts', key), new Uint8Array(data))
  registeredFonts.add(key)
  return true
}

/** The `@font-face` rules of the fonts a page names, each read from the file kept for its key. */
async function fontFaces(fonts: readonly PageFont[]): Promise<string | null> {
  const dir = await folder()
  let css = ''
  for (const font of fonts) {
    const valid =
      registeredFonts.has(font.key) &&
      typeof font.family === 'string' &&
      FONT_WEIGHT.test(font.weight) &&
      FONT_STYLES.has(font.style) &&
      (font.unicodeRange === undefined || UNICODE_RANGE.test(font.unicodeRange))
    if (!valid) return null
    const url = pathToFileURL(join(dir, 'fonts', font.key)).href
    const range = font.unicodeRange ? `;unicode-range:${font.unicodeRange}` : ''
    css += `@font-face{font-family:${JSON.stringify(font.family)};src:url(${JSON.stringify(url)});font-weight:${font.weight};font-style:${font.style}${range}}`
  }
  return css
}

interface PooledWindow {
  window: BrowserWindow
  /** The file its page is written to, one a window. */
  file: string
  busy: boolean
}

const pool: PooledWindow[] = []
const waiting: ((slot: PooledWindow) => void)[] = []
let idleTimer: ReturnType<typeof setTimeout> | null = null

function closePool(): void {
  for (const slot of pool.splice(0)) {
    if (!slot.window.isDestroyed()) slot.window.destroy()
  }
}

/** A window of the pool that lays out nothing now; waits for one when all do. */
async function acquire(): Promise<PooledWindow> {
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = null
  const free = pool.find((slot) => !slot.busy && !slot.window.isDestroyed())
  if (free) {
    free.busy = true
    return free
  }
  if (pool.length < POOL_SIZE) {
    const slot: PooledWindow = {
      window: layoutWindow(800, 600),
      file: join(await folder(), `page-${pool.length}.html`),
      busy: true
    }
    pool.push(slot)
    return slot
  }
  return new Promise((resolve) => {
    waiting.push(resolve)
  })
}

function release(slot: PooledWindow): void {
  const next = waiting.shift()
  if (next) {
    next(slot)
    return
  }
  slot.busy = false
  if (pool.some((other) => other.busy)) return
  // Kept a while for the pages that follow, then let go with their renderers.
  idleTimer = setTimeout(closePool, POOL_IDLE_MS)
}

/**
 * A snapshot of a page given as one HTML string, laid out in one of a few hidden windows kept
 * between pages: a document opening asks for hundreds, and a window that stays keeps its
 * renderer and the fonts it has read. Null when the request is not one this reads.
 */
export async function snapshotHTMLPage(request: HTMLSnapshotRequest): Promise<unknown> {
  if (!validStyles(request.styles) || typeof request.html !== 'string') return null
  const faces = await fontFaces(Array.isArray(request.fonts) ? request.fonts : [])
  if (faces === null) return null
  const width = Math.max(1, Math.round(Number(request.width) || 0))
  const height = Math.max(1, Math.round(Number(request.height) || 0))
  const slot = await acquire()
  try {
    const { window } = slot
    await writeFile(slot.file, withFontFiles(request.html))
    window.setContentSize(width, windowHeight(width, height))
    await loadUnpainted(window, slot.file)
    await window.webContents.insertCSS(`html{scrollbar-width:none}${faces}`)
    await window.webContents.executeJavaScript(LAID_OUT)
    return await captureSnapshot(window, request.styles)
  } catch (error) {
    // A window that failed is not trusted with the next page.
    const at = pool.indexOf(slot)
    if (at !== -1) pool.splice(at, 1)
    if (!slot.window.isDestroyed()) slot.window.destroy()
    throw error
  } finally {
    if (pool.includes(slot)) release(slot)
    // Those waiting for the window that went get a new one.
    else if (waiting.length > 0) release(await acquire())
  }
}

/** Lets the pool's windows and files go, as when the app quits. */
export async function disposePageSnapshots(): Promise<void> {
  if (idleTimer !== null) clearTimeout(idleTimer)
  idleTimer = null
  closePool()
  const dir = await workFolder?.catch(() => null)
  workFolder = null
  registeredFonts.clear()
  if (dir) await rm(dir, { recursive: true, force: true })
}
