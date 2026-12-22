import { toUint8Array } from 'js-base64'

import { IS_BROWSER } from '#core/constants'
import type { RGBAImage } from '#core/io/formats/raster/pixels'

/**
 * Encodes RGBA pixels with the browser's own encoder, for the formats this build of CanvasKit
 * has none for. Null outside a browser, or when it cannot write the format either.
 */
export function encodeInBrowser(
  { data: pixels, width, height }: RGBAImage,
  { format, quality }: { format: 'JPG' | 'WEBP'; quality: number }
): Uint8Array | null {
  if (!IS_BROWSER) return null
  const type = { JPG: 'image/jpeg', WEBP: 'image/webp' }[format]
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')
    if (!context) return null
    const image = context.createImageData(width, height)
    image.data.set(pixels)
    context.putImageData(image, 0, 0)
    const [header, data] = canvas.toDataURL(type, quality / 100).split(',')
    // A browser without the encoder answers with a PNG, which must not pass for the format.
    return header.startsWith(`data:${type}`) && data ? toUint8Array(data) : null
  } catch (error) {
    console.warn('The browser could not encode the image:', error)
    return null
  }
}
