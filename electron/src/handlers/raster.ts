import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { BrowserWindow, nativeImage, session } from 'electron'

/** Past this many pixels on a side, Chromium cannot capture a page in one piece. */
const MAX_EDGE = 16_384
const PARTITION = 'kalka-raster'
const DEFAULT_JPEG_QUALITY = 92
/** Chromium's PDF page sizes are in inches; CSS pixels are 96 to the inch. */
const PIXELS_PER_INCH = 96

/** A color in 0–1 channels, as the scene graph stores it. */
export interface PageBackground {
  r: number
  g: number
  b: number
  a: number
}

/** A page already written to disk, with the files it refers to beside it. */
export interface RenderPageRequest {
  file: string
  width: number
  height: number
  scale: number
  format: 'PNG' | 'JPG' | 'PDF'
  quality?: number
  /** What the page is drawn on; transparent without, as an export of layers is. */
  background?: PageBackground
}

/** The app's exports: a standalone page as one HTML string. */
export type RenderHTMLRequest = Omit<RenderPageRequest, 'file'> & { html: string }

const TRANSPARENT: PageBackground = { r: 0, g: 0, b: 0, a: 0 }

let rasterSession: Electron.Session | null = null

/** A session of its own that loads nothing but the page file and the data it inlines. */
function isolatedSession(): Electron.Session {
  if (rasterSession) return rasterSession
  const own = session.fromPartition(PARTITION)
  own.webRequest.onBeforeRequest((details, callback) =>
    callback({ cancel: !/^(?:file|data):/.test(details.url) })
  )
  own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  rasterSession = own
  return own
}

/**
 * The page's own background gives way, the body's included, so the color fills the image. The
 * channels are made numbers whatever arrives, so the rule can only ever set a color.
 */
function backgroundCSS({ r, g, b, a }: PageBackground): string {
  const unit = (value: number) => Math.min(1, Math.max(0, Number(value) || 0))
  const channel = (value: number) => Math.round(unit(value) * 255)
  const color = `rgb(${channel(r)} ${channel(g)} ${channel(b)} / ${unit(a)})`
  return `html{background:${color}!important}body{background:transparent!important}`
}

// A page drawn next to others is in a frame, with fonts of its own.
const SETTLE = `Promise.all([document, ...Array.from(document.querySelectorAll('iframe'), (frame) => frame.contentDocument)].map((page) => page?.fonts.ready))
  .then(() => Promise.all(Array.from(document.images, (image) => image.decode().catch(() => null))))
  .then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))`

/** A window that is never shown, in the session that loads nothing from the network. */
export function hiddenWindow(width: number, height: number): BrowserWindow {
  return new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    enableLargerThanScreen: true,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session: isolatedSession(),
      spellcheck: false,
      backgroundThrottling: false
    }
  })
}

/**
 * Loads a page file in a hidden window sized `width` by `height`, with `styles` added, and waits
 * until its fonts and images are ready and it has drawn.
 */
export async function loadSettled(
  window: BrowserWindow,
  file: string,
  width: number,
  height: number,
  styles: readonly string[] = []
): Promise<void> {
  window.setContentSize(width, height)
  await window.loadFile(file)
  // Layers drawn past the page, such as a frame's unclipped content, must not bring scrollbars
  // into the image.
  await window.webContents.insertCSS('html{scrollbar-width:none}')
  for (const css of styles) await window.webContents.insertCSS(css)
  await window.webContents.executeJavaScript(SETTLE)
}

/**
 * The window's page as a PNG, `width` by `height`. `capturePage` copies the last frame the window
 * happened to finish, which on a large page or a busy computer can be from before its scale or its
 * text; the DevTools protocol draws the page as it is now and waits for that frame.
 */
async function capturePNG(window: BrowserWindow, width: number, height: number): Promise<Buffer> {
  const { debugger: devtools } = window.webContents
  devtools.attach()
  // Clear behind the page: the page's own rules say what it is drawn on.
  await devtools.sendCommand('Emulation.setDefaultBackgroundColorOverride', {
    color: { r: 0, g: 0, b: 0, a: 0 }
  })
  const { data } = await devtools.sendCommand('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width, height, scale: 1 }
  })
  return Buffer.from(data, 'base64')
}

/** Runs `use` on a page given as one HTML string, written to a folder of its own meanwhile. */
export async function withPageFile<Result>(
  html: string,
  use: (file: string) => Promise<Result>
): Promise<Result> {
  const dir = await mkdtemp(join(tmpdir(), 'kalka-raster-'))
  const file = join(dir, 'page.html')
  await writeFile(file, html)
  try {
    return await use(file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Draws a page the way the canvas draws it: Chromium lays it out and paints it in a window that
 * is never shown, once its fonts and images are ready, then captures it or prints it to PDF.
 * Returns null when an image would be too large to capture.
 */
export async function renderPage(request: RenderPageRequest): Promise<Uint8Array | null> {
  const scale = request.format === 'PDF' || request.scale <= 0 ? 1 : request.scale
  const width = Math.max(1, Math.round(request.width * scale))
  const height = Math.max(1, Math.round(request.height * scale))
  if (request.format !== 'PDF' && (width > MAX_EDGE || height > MAX_EDGE)) return null

  const window = hiddenWindow(width, height)
  try {
    // The page scales itself, so it lays out at its own size and paints at the export's.
    // A PNG of layers is transparent where they draw nothing, as in Figma, whatever background
    // the page's reset gives its body; a JPG has no transparency, so it keeps the page's white.
    const background = request.background ?? (request.format === 'PNG' ? TRANSPARENT : undefined)
    await loadSettled(window, request.file, width, height, [
      ...(scale === 1 ? [] : [`html{zoom:${scale}}`]),
      ...(background ? [backgroundCSS(background)] : [])
    ])
    if (request.format === 'PDF') {
      const pdf = await window.webContents.printToPDF({
        printBackground: true,
        pageSize: { width: width / PIXELS_PER_INCH, height: height / PIXELS_PER_INCH },
        margins: { top: 0, right: 0, bottom: 0, left: 0 }
      })
      return new Uint8Array(pdf)
    }
    const png = await capturePNG(window, width, height)
    let image = nativeImage.createFromBuffer(png)
    const size = image.getSize()
    const exact = size.width === width && size.height === height
    if (exact && request.format === 'PNG') return new Uint8Array(png)
    if (!exact) image = image.resize({ width, height })
    const bytes =
      request.format === 'JPG'
        ? image.toJPEG(request.quality ?? DEFAULT_JPEG_QUALITY)
        : image.toPNG()
    return new Uint8Array(bytes)
  } finally {
    window.destroy()
  }
}

/** The app's image and PDF exports and `.fig` thumbnails, drawn from one HTML string. */
export async function renderHTMLPage({
  html,
  ...request
}: RenderHTMLRequest): Promise<Uint8Array | null> {
  return withPageFile(html, (file) => renderPage({ ...request, file }))
}
