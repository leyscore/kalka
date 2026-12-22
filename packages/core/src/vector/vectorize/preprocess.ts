import type { CanvasKit, Image } from 'canvaskit-wasm'

import type { Size } from '@kalka/scene-graph/primitives'

/** What the services that trace images accept, or trace well. */
const SHORTEST_SIDE = 256
const LONGEST_SIDE = 4096
const MOST_PIXELS = 16_000_000
const MOST_BYTES = 5 * 1024 * 1024

export type GetCanvasKit = () => CanvasKit | null

/** An image as PNG, at a size that can be traced. */
export interface PreprocessForVectorizeResult {
  pngBytes: Uint8Array
  originalWidth: number
  originalHeight: number
  width: number
  height: number
}

function scaled({ width, height }: Size, scale: number): Size {
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** The nearest size that is neither too small nor too large; the most pixels wins. */
function traceableSize(size: Size): Size {
  const shortest = Math.min(size.width, size.height)
  if (shortest < SHORTEST_SIDE) size = scaled(size, SHORTEST_SIDE / shortest)
  const longest = Math.max(size.width, size.height)
  if (longest > LONGEST_SIDE) size = scaled(size, LONGEST_SIDE / longest)
  const pixels = size.width * size.height
  if (pixels > MOST_PIXELS) size = scaled(size, Math.sqrt(MOST_PIXELS / pixels))
  return size
}

function toPNG(ck: CanvasKit, image: Image): Uint8Array | null {
  const bytes = image.encodeToBytes(ck.ImageFormat.PNG, 100)
  return bytes && new Uint8Array(bytes)
}

/** The image as PNG at another size, transparent where it was. */
function toResizedPNG(ck: CanvasKit, image: Image, { width, height }: Size): Uint8Array | null {
  const info = {
    width,
    height,
    alphaType: ck.AlphaType.Unpremul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB
  }
  const pixels = ck.Malloc(Uint8Array, width * height * 4)
  const surface = ck.MakeRasterDirectSurface(info, pixels, width * 4)
  try {
    if (!surface) return null
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    const whole = ck.XYWHRect(0, 0, image.width(), image.height())
    const target = ck.XYWHRect(0, 0, width, height)
    const { FilterMode, MipmapMode } = ck
    canvas.drawImageRectOptions(image, whole, target, FilterMode.Linear, MipmapMode.None, null)
    surface.flush()
    const resized = surface.makeImageSnapshot()
    const png = toPNG(ck, resized)
    resized.delete()
    return png
  } finally {
    surface?.delete()
    ck.Free(pixels)
  }
}

/** An image made ready for tracing, or null when it cannot be read or stays too heavy. */
export function preprocessForVectorize(
  bytes: Uint8Array,
  getCk: GetCanvasKit
): PreprocessForVectorizeResult | null {
  const ck = getCk()
  const image = ck?.MakeImageFromEncoded(bytes)
  if (!ck || !image) return null
  try {
    const original = { width: image.width(), height: image.height() }
    const size = traceableSize(original)
    const isKept = size.width === original.width && size.height === original.height
    const pngBytes = isKept ? toPNG(ck, image) : toResizedPNG(ck, image, size)
    if (!pngBytes || pngBytes.length === 0 || pngBytes.length > MOST_BYTES) return null
    return { pngBytes, originalWidth: original.width, originalHeight: original.height, ...size }
  } finally {
    image.delete()
  }
}
