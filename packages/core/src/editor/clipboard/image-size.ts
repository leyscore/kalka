import type { CanvasKit } from 'canvaskit-wasm'

import type { Size } from '@kalka/scene-graph/primitives'

/** A placed image is made to fit in a square of this side, keeping its proportions. */
const LARGEST_SIDE = 4096

function readWithCanvasKit(canvasKit: CanvasKit, bytes: Uint8Array): Size | null {
  const image = canvasKit.MakeImageFromEncoded(bytes)
  if (!image) return null
  const size = { width: image.width(), height: image.height() }
  image.delete()
  return size
}

async function readWithBrowser(bytes: Uint8Array): Promise<Size | null> {
  if (typeof createImageBitmap !== 'function') return null
  try {
    const bitmap = await createImageBitmap(new Blob([bytes.slice()]))
    const { width, height } = bitmap
    bitmap.close()
    return { width, height }
    // oxlint-disable-next-line kalka/no-silent-catch -- An image the browser cannot decode is skipped, as CanvasKit skips it.
  } catch {
    return null
  }
}

/**
 * The size to place an image at, or null when it cannot be decoded. Read with CanvasKit when the
 * editor has it, else by the browser.
 */
export async function placedImageSize(
  canvasKit: CanvasKit | null,
  bytes: Uint8Array
): Promise<Size | null> {
  const size = canvasKit ? readWithCanvasKit(canvasKit, bytes) : await readWithBrowser(bytes)
  if (!size) return null
  const scale = Math.min(LARGEST_SIDE / size.width, LARGEST_SIDE / size.height)
  if (scale >= 1) return size
  return { width: Math.round(size.width * scale), height: Math.round(size.height * scale) }
}
