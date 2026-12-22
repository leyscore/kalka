import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { CanvasKit } from 'canvaskit-wasm'
import { isValid, toUint8Array } from 'js-base64'

import {
  DISPLAY_LIST_STYLES,
  DisplayResources,
  displayListFromSnapshot,
  drawDisplayList,
  MACOS_TEXT_DILATION,
  parseCapturedSnapshot,
  type DisplayList
} from '@kalka/core/display-list'
import { comparePNGs, createCanvasKitRasterCodec } from '@kalka/core/io/formats/raster'

import type { RenderHost } from './host'
import type { ArtboardPage } from './pages'

/** How one artboard's replay compares with what Chromium drew. */
export interface ArtboardResult {
  name: string
  width: number
  height: number
  /** Drawing operations in its list. */
  ops: number
  /** The list as JSON, in bytes. */
  bytes: number
  /** What the list could not describe, or the replay lacked: a Chromium picture stands in. */
  unsupported: string[]
  /** Pixels that differ from Chromium's, in percent; null when either picture is missing. */
  diffPercent: number | null
  /** The most a line of text came out wider or narrower than Chromium drew it, in pixels. */
  textDrift: number
  snapshotMs: number
  convertMs: number
  drawMs: number
}

const DATA_URL = /^data:[^;,]*;base64,(.*)$/s

/** The bytes of an image a page names: inlined, or a file beside the page. */
async function imageBytes(source: string, dir: string): Promise<Uint8Array | null> {
  const inlined = DATA_URL.exec(source)?.[1]
  if (inlined !== undefined) return isValid(inlined) ? toUint8Array(inlined) : null
  if (source.startsWith('data:')) return null
  const path = source.startsWith('file:') ? fileURLToPath(source) : join(dir, source)
  return readFile(path).then(
    (bytes) => new Uint8Array(bytes),
    () => null
  )
}

/** The resources a page's list is replayed with: its font files and its images. */
async function resourcesFor(
  ck: CanvasKit,
  page: ArtboardPage,
  list: DisplayList,
  fontFiles: Map<string, Uint8Array>
): Promise<DisplayResources> {
  const resources = new DisplayResources(ck)
  for (const font of page.fonts) {
    let data = fontFiles.get(font.path)
    if (!data) {
      data = new Uint8Array(await readFile(font.path))
      fontFiles.set(font.path, data)
    }
    resources.addFont({ family: font.family, weight: font.weight, italic: font.italic, data })
  }
  for (const source of list.images) {
    const bytes = await imageBytes(source, page.dir)
    if (bytes) resources.addImage(source, bytes)
  }
  return resources
}

/** Three pictures side by side on white: Chromium's, the replay, and where they differ. */
function sideBySide(ck: CanvasKit, pictures: (Uint8Array | null)[]): Uint8Array | null {
  const images = pictures.map((bytes) => (bytes ? ck.MakeImageFromEncoded(bytes) : null))
  const first = images.find(Boolean)
  if (!first) return null
  const gap = 16
  const width = first.width()
  const surface = ck.MakeSurface(width * images.length + gap * (images.length - 1), first.height())
  if (!surface) return null
  const canvas = surface.getCanvas()
  canvas.clear(ck.WHITE)
  for (const [index, image] of images.entries()) {
    if (image) canvas.drawImage(image, index * (width + gap), 0, null)
    image?.delete()
  }
  const snapshot = surface.makeImageSnapshot()
  const encoded = snapshot.encodeToBytes(ck.ImageFormat.JPEG, 85)
  snapshot.delete()
  surface.delete()
  return encoded ? new Uint8Array(encoded) : null
}

export interface CompareOptions {
  /** Device pixels per CSS pixel both pictures are drawn at. */
  scale: number
  /** How much thicker than their outlines dark glyphs draw, {@link MACOS_TEXT_DILATION} on macOS. */
  textDilation?: number
  /** Artboards differing by more than this many percent get a side-by-side picture. */
  sideBySideAbove: number
}

/**
 * Has Chromium draw an artboard's page and tell what it laid out, replays the display list made
 * from that with CanvasKit, and compares the two pictures. Writes the list, both pictures and,
 * where they differ enough, a side-by-side one, beside the page.
 */
export async function compareArtboard(
  ck: CanvasKit,
  host: RenderHost,
  page: ArtboardPage,
  fontFiles: Map<string, Uint8Array>,
  options: CompareOptions
): Promise<ArtboardResult> {
  const { scale } = options
  const chromiumFile = join(page.dir, `chromium@${scale}.png`)
  const snapshotFile = join(page.dir, 'snapshot.json')
  const size = { file: page.file, width: page.width, height: page.height }
  const rendered = await host.request({
    type: 'render',
    ...size,
    output: chromiumFile,
    scale,
    format: 'PNG'
  })
  const snapshotStart = performance.now()
  const answered = await host.request({
    type: 'snapshot',
    ...size,
    output: snapshotFile,
    styles: [...DISPLAY_LIST_STYLES]
  })
  const snapshotMs = performance.now() - snapshotStart
  if (answered !== 'written') throw new Error(`No snapshot of ${page.name}`)
  const snapshot = parseCapturedSnapshot(await readFile(snapshotFile, 'utf8'))
  if (!snapshot) throw new Error(`Unreadable snapshot of ${page.name}`)

  const convertStart = performance.now()
  const list = displayListFromSnapshot(snapshot, { width: page.width, height: page.height })
  const convertMs = performance.now() - convertStart
  const json = JSON.stringify(list)
  await writeFile(join(page.dir, 'list.json'), json)

  const resources = await resourcesFor(ck, page, list, fontFiles)
  const surface = ck.MakeSurface(Math.round(page.width * scale), Math.round(page.height * scale))
  if (!surface) throw new Error('CanvasKit could not make a surface')
  const canvas = surface.getCanvas()
  canvas.clear(ck.TRANSPARENT)
  canvas.scale(scale, scale)
  const drawStart = performance.now()
  const drawn = drawDisplayList(ck, canvas, list, resources, {
    snapScale: scale,
    textDilation: options.textDilation ?? (process.platform === 'darwin' ? MACOS_TEXT_DILATION : 0)
  })
  surface.flush()
  const drawMs = performance.now() - drawStart
  const image = surface.makeImageSnapshot()
  const encoded = image.encodeToBytes(ck.ImageFormat.PNG, 100)
  image.delete()
  surface.delete()
  resources.delete()
  const replay = encoded ? new Uint8Array(encoded) : null
  if (replay) await writeFile(join(page.dir, `replay@${scale}.png`), replay)

  const chromium = rendered === 'written' ? new Uint8Array(await readFile(chromiumFile)) : null
  const diff =
    chromium && replay ? comparePNGs(createCanvasKitRasterCodec(ck), chromium, replay) : null
  const diffPercent = diff ? (100 * diff.changedPixels) / (diff.width * diff.height) : null
  if (diff && diffPercent !== null && diffPercent > options.sideBySideAbove) {
    const side = sideBySide(ck, [chromium, replay, diff.mask])
    if (side) await writeFile(join(page.dir, `side@${scale}.jpg`), side)
  }
  return {
    name: page.name,
    width: page.width,
    height: page.height,
    ops: list.ops.length,
    bytes: json.length,
    unsupported: [...list.unsupported, ...drawn.missing],
    diffPercent,
    textDrift: drawn.textDrift,
    snapshotMs,
    convertMs,
    drawMs
  }
}
