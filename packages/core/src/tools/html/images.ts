import { fromUint8Array } from 'js-base64'

import {
  mediaURL,
  replaceDataImages,
  replaceHTMLDataImages,
  rewriteHTMLImageSources
} from '@kalka/dom-css/export'
import type { SceneGraph } from '@kalka/scene-graph'
import {
  computeImageHash,
  imageDimensions,
  imageExtension,
  videoType
} from '@kalka/scene-graph/images'

/**
 * How HTML for agents names a document image instead of embedding its bytes:
 * `kalka-image:<hash>`, the name the image is stored under.
 */
export const IMAGE_REFERENCE_SCHEME = 'kalka-image:'

/** A reference; inside the data URL of an SVG file its colon is encoded. */
const IMAGE_REFERENCE = /kalka-image(:|%3A)([0-9A-Za-z_-]+)/g
/** An embedded image as the data URL of an SVG file around it spells it. */
const NESTED_IMAGE = /data%3Aimage%2F(?:[\w.-]|%2B)+%3Bbase64%2C(?:[\w.-]|%2B|%2F|%3D)*/g
const REFERENCE_HASH = /^[0-9A-Za-z_-]+$/

const MIME_TYPES: Readonly<Partial<Record<string, string>>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml'
}

/** An image HTML for agents refers to, described rather than embedded. */
export interface HTMLImageReference {
  src: string
  mimeType: string
  width?: number
  height?: number
  byteLength: number
}

/** The hash each image is stored under, by the hash of its bytes; most are the same. */
function storedHashes(graph: SceneGraph): Map<string, string> {
  return new Map([...graph.images].map(([hash, bytes]) => [computeImageHash(bytes), hash]))
}

/**
 * `html` with each embedded image replaced by a `kalka-image:<hash>` reference, and the images
 * it refers to, so an agent reads the structure without kilobytes of Base64.
 */
export function referenceHTMLImages(
  graph: SceneGraph,
  html: string
): { html: string; images: HTMLImageReference[] } {
  const images = new Map<string, HTMLImageReference>()
  let hashes: Map<string, string> | undefined
  const reference = (bytes: Uint8Array) => {
    hashes ??= storedHashes(graph)
    const hash = hashes.get(computeImageHash(bytes))
    // A name a reference cannot spell, from an older document, keeps the image embedded.
    if (hash === undefined || !REFERENCE_HASH.test(hash)) return undefined
    const src = `${IMAGE_REFERENCE_SCHEME}${hash}`
    if (!images.has(src)) {
      const size = imageDimensions(bytes)
      images.set(src, {
        src,
        mimeType:
          MIME_TYPES[imageExtension(bytes)] ?? videoType(bytes) ?? 'application/octet-stream',
        ...size,
        byteLength: bytes.length
      })
    }
    return src
  }
  const referenced = replaceHTMLDataImages(html, reference)
  // A faded or adjusted picture is inside an SVG file, itself in the page's CSS.
  const nested = referenced.includes('data%3Aimage')
    ? rewriteHTMLImageSources(referenced, (text) =>
        text.replace(NESTED_IMAGE, (url) =>
          encodeURIComponent(replaceDataImages(decodeURIComponent(url), reference))
        )
      )
    : referenced
  return { html: nested, images: [...images.values()] }
}

/**
 * `html` with each `kalka-image:<hash>` reference to an image the document holds embedded again,
 * so HTML read with `get_html` can be written back with its images. HTML to be `shown` here only
 * points to its clips.
 */
export function resolveHTMLImageReferences(
  graph: SceneGraph,
  html: string,
  { shown = false } = {}
): string {
  if (!html.includes('kalka-image')) return html
  return rewriteHTMLImageSources(html, (text) =>
    text.replace(IMAGE_REFERENCE, (reference, colon: string, hash: string) => {
      const bytes = graph.images.get(hash)
      if (!bytes) return reference
      const nested = colon !== ':'
      if (shown && !nested && videoType(bytes)) return mediaURL(bytes)
      const mimeType = MIME_TYPES[imageExtension(bytes)] ?? videoType(bytes) ?? 'image/png'
      const url = `data:${mimeType};base64,${fromUint8Array(bytes)}`
      return nested ? encodeURIComponent(url) : url
    })
  )
}
