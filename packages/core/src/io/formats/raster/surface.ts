import type { CanvasKit, ImageInfo, MallocObj, Surface } from 'canvaskit-wasm'

import type { Size } from '@kalka/scene-graph/primitives'

const CHANNELS = 4

/** Eight-bit sRGB pixels of this size, the format every export is drawn and read in. */
export function pixelInfo(
  ck: CanvasKit,
  { width, height }: Size,
  alpha: 'premultiplied' | 'straight'
): ImageInfo {
  return {
    width,
    height,
    alphaType: alpha === 'straight' ? ck.AlphaType.Unpremul : ck.AlphaType.Premul,
    colorType: ck.ColorType.RGBA_8888,
    colorSpace: ck.ColorSpace.SRGB
  }
}

/** The bytes a row of pixels takes; rows follow each other with no padding. */
export function rowBytes(width: number): number {
  return width * CHANNELS
}

/**
 * Lends a surface whose pixels stay in memory CanvasKit can be asked for, and frees both once
 * `use` returns. Null when CanvasKit has no surface this large.
 */
export function withSurface<T>(
  ck: CanvasKit,
  size: Size,
  use: (surface: Surface, pixels: MallocObj) => T | null
): T | null {
  const stride = rowBytes(size.width)
  const pixels = ck.Malloc(Uint8Array, stride * size.height)
  try {
    const info = pixelInfo(ck, size, 'premultiplied')
    const surface = ck.MakeRasterDirectSurface(info, pixels, stride)
    if (!surface) return null
    try {
      return use(surface, pixels)
    } finally {
      surface.delete()
    }
  } finally {
    ck.Free(pixels)
  }
}
