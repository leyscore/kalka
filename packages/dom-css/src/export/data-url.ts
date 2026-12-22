import { fromUint8Array } from 'js-base64'

import { imageExtension, videoType } from '@kalka/scene-graph/images'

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

/** The address of each clip, as good as long as its bytes are there. */
const played = new WeakMap<Uint8Array, string>()

/** What an element of a page in this browser loads for a picture or a clip of the document. */
export function mediaURL(bytes: Uint8Array): string {
  const type = videoType(bytes)
  if (!type) return imageDataURL(bytes)
  let url = played.get(bytes)
  if (url === undefined) {
    // A clip is too long to be copied into the page as text each time it is drawn.
    url = URL.createObjectURL(new Blob([bytes.slice()], { type }))
    played.set(bytes, url)
  }
  return url
}
