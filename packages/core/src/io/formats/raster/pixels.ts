import type { CanvasKit, Image } from 'canvaskit-wasm'

import type { Size } from '@kalka/scene-graph/primitives'

import { pixelInfo, rowBytes } from './surface'

/** Straight-alpha sRGB pixels, four bytes each, row after row with no padding. */
export interface RGBAImage extends Size {
  data: Uint8Array
}

/** Reads and writes image files for tools that work on pixels; CanvasKit's in app and CLI. */
export interface RasterCodec {
  decode(bytes: Uint8Array): RGBAImage | null
  encodePNG(image: RGBAImage): Uint8Array | null
}

/** What `use` makes of an image, which is freed after; null without an image. */
function consume<T>(image: Image | null, use: (image: Image) => T): T | null {
  if (!image) return null
  try {
    return use(image)
  } finally {
    image.delete()
  }
}

export function createCanvasKitRasterCodec(ck: CanvasKit): RasterCodec {
  return {
    decode: (bytes) =>
      consume(ck.MakeImageFromEncoded(bytes), (image) => {
        const size = { width: image.width(), height: image.height() }
        const data = image.readPixels(0, 0, pixelInfo(ck, size, 'straight'))
        // Eight-bit pixels always read back as bytes.
        return data instanceof Uint8Array ? { ...size, data } : null
      }),
    encodePNG: ({ data, ...size }) => {
      const image = ck.MakeImage(pixelInfo(ck, size, 'straight'), data, rowBytes(size.width))
      return consume(image, (made) => {
        const encoded = made.encodeToBytes(ck.ImageFormat.PNG, 100)
        return encoded && new Uint8Array(encoded)
      })
    }
  }
}
