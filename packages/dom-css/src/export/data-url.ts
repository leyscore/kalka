import { fromUint8Array } from 'js-base64'

import { imageExtension } from '@kalka/scene-graph/images'

/**
 * Each image's data URL, kept for as long as its bytes are. Every artboard drawn or pictured
 * projects its layers again, and encoded each photo it shows again with them: a zoom out over a
 * document of photos encoded hundreds of megabytes.
 */
const encoded = new WeakMap<Uint8Array, string>()

/**
 * An image's bytes as a data URL. An SVG only draws under its own type; browsers recognise
 * raster formats whatever type they are given.
 */
export function imageDataURL(bytes: Uint8Array): string {
  let url = encoded.get(bytes)
  if (url === undefined) {
    const type = imageExtension(bytes) === 'svg' ? 'image/svg+xml' : 'image/png'
    url = `data:${type};base64,${fromUint8Array(bytes)}`
    encoded.set(bytes, url)
  }
  return url
}

/** {@link imageDataURL} inside the data URL of an SVG file, where it is encoded once more. */
const encodedTwice = new WeakMap<Uint8Array, string>()

export function encodedImageDataURL(bytes: Uint8Array): string {
  let url = encodedTwice.get(bytes)
  if (url === undefined) {
    url = encodeURIComponent(imageDataURL(bytes))
    encodedTwice.set(bytes, url)
  }
  return url
}
