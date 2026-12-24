import type { Canvas, CanvasKit, Surface } from 'canvaskit-wasm'

import type { DrawnDisplayList } from '#core/display-list/render/client'

/** Copies what a CPU surface drew into a bitmap, through CanvasKit's own memory. */
async function readBack(
  ck: CanvasKit,
  canvas: Canvas,
  width: number,
  height: number
): Promise<DrawnDisplayList> {
  // The pixels are read straight into CanvasKit's memory and handed to the bitmap from there:
  // read into a new buffer, each picture left megabytes of garbage in the worker, which held
  // hundreds of megabytes while pictures were drawn.
  const pixels = ck.Malloc(Uint8Array, width * height * 4)
  try {
    const read = canvas.readPixels(
      0,
      0,
      {
        width,
        height,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      },
      pixels,
      width * 4
    )
    if (!(read instanceof Uint8Array)) return { bitmap: null, missing: ['pixels'] }
    // CanvasKit's memory is an ordinary buffer: a view of it is handed over without a copy.
    const rgba =
      read.buffer instanceof ArrayBuffer
        ? new Uint8ClampedArray(read.buffer, read.byteOffset, read.byteLength)
        : new Uint8ClampedArray(read)
    return { bitmap: await createImageBitmap(new ImageData(rgba, width, height)), missing: [] }
  } finally {
    ck.Free(pixels)
  }
}

/**
 * Draws a picture of `width` × `height` pixels on the CPU: `paint` draws it and says what it
 * lacked, and without all of it there is no bitmap.
 */
export async function drawOnCpu(
  ck: CanvasKit,
  width: number,
  height: number,
  paint: (surface: Surface) => Promise<string[]>
): Promise<DrawnDisplayList> {
  const surface = ck.MakeSurface(width, height)
  if (!surface) return { bitmap: null, missing: ['surface'] }
  try {
    const missing = await paint(surface)
    if (missing.length > 0) return { bitmap: null, missing }
    return await readBack(ck, surface.getCanvas(), width, height)
  } finally {
    // `delete` alone leaves the pixels allocated: a page of two thousand artboards left a
    // gigabyte of them in the worker.
    surface.dispose()
  }
}
