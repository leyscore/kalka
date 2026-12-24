import type { Size } from '@kalka/scene-graph/primitives'

import { IMAGE_ATTACHMENT_MAX_EDGE, shrinkingScale } from '@/app/ai/attachment/image/scale'
import {
  isImageAttachmentMediaType,
  type ImageAttachmentMediaType,
  type PreparedImageAttachment
} from '@/app/ai/attachment/image/types'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_PIXELS = 40_000_000
/** Used when neither the size nor the viewBox of an SVG says how large it is. */
const SVG_FALLBACK_EDGE = 512

const TOO_HEAVY = 'Images must be 20 MB or smaller.'
const UNSUPPORTED = 'Choose a PNG, JPEG, or WebP image.'
const UNAVAILABLE = 'Image attachments are unavailable in this environment.'
const FAILED = 'Could not prepare the image.'

/** Browsers have these; the tests' runtime has only some. */
const objectURLs: Partial<Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>> = URL

export function createImagePreviewURL(blob: Blob): string {
  if (!objectURLs.createObjectURL) throw new TypeError(UNAVAILABLE)
  return URL.createObjectURL(blob)
}

export function revokeImagePreviewURL(url: string): void {
  if (objectURLs.revokeObjectURL) URL.revokeObjectURL(url)
}

/** Why a file cannot be sent as an image, or null when it can. */
export function validateImageAttachmentFile({ type, size }: File): string | null {
  if (!isImageAttachmentMediaType(type)) return UNSUPPORTED
  return size > MAX_FILE_BYTES ? TOO_HEAVY : null
}

/** Some systems leave `type` empty for SVG files, so the extension decides then. */
export function isSVGFile({ type, name }: File): boolean {
  return type === 'image/svg+xml' || (!type && /\.svg$/i.test(name))
}

/** SVG counts too: `rasterizeSVGAttachment` makes a picture of it that models accept. */
export function isAttachableImageFile(file: File): boolean {
  return file.type.startsWith('image/') || isSVGFile(file)
}

/** Decodes a picture for as long as `use` reads it. An `<img>` never runs an SVG's scripts. */
async function withImage<T>(blob: Blob, use: (image: HTMLImageElement) => Promise<T>): Promise<T> {
  if (typeof Image === 'undefined') throw new TypeError(UNAVAILABLE)
  const url = createImagePreviewURL(blob)
  try {
    const image = new Image()
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = () => reject(new Error('Could not decode the image.'))
      image.src = url
    })
    return await use(image)
  } finally {
    revokeImagePreviewURL(url)
  }
}

/** Draws a picture at `scale` and encodes it. */
async function redraw(
  image: HTMLImageElement,
  { width, height }: Size,
  scale: number,
  mediaType: ImageAttachmentMediaType
): Promise<Blob> {
  const pixels = (length: number) => Math.max(1, Math.round(length * scale))
  const canvas = Object.assign(document.createElement('canvas'), {
    width: pixels(width),
    height: pixels(height)
  })
  const context = canvas.getContext('2d')
  if (!context) throw new Error(FAILED)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mediaType, mediaType === 'image/png' ? undefined : 0.88)
  })
  if (!blob) throw new Error(FAILED)
  return blob
}

/**
 * Vision models refuse SVG. The PNG is made as large as attachments may be, whatever size the SVG
 * asks for, since vectors lose nothing by growing.
 */
export function rasterizeSVGAttachment(
  file: File,
  maxEdge = IMAGE_ATTACHMENT_MAX_EDGE
): Promise<File> {
  if (file.size > MAX_FILE_BYTES) return Promise.reject(new Error(TOO_HEAVY))
  return withImage(new Blob([file], { type: 'image/svg+xml' }), async (image) => {
    const width = image.naturalWidth || SVG_FALLBACK_EDGE
    const height = image.naturalHeight || SVG_FALLBACK_EDGE
    const scale = maxEdge / Math.max(width, height)
    const blob = await redraw(image, { width, height }, scale, 'image/png')
    return new File([blob], `${file.name.replace(/\.svg$/i, '')}.png`, { type: 'image/png' })
  })
}

/** Decodes and encodes an image again, so what is sent is small and really is a picture. */
export async function prepareImageAttachment(
  file: File,
  maxEdge = IMAGE_ATTACHMENT_MAX_EDGE
): Promise<PreparedImageAttachment> {
  const refusal = validateImageAttachmentFile(file)
  const mediaType = file.type
  if (refusal || !isImageAttachmentMediaType(mediaType)) throw new Error(refusal ?? UNSUPPORTED)
  return withImage(file, async (image) => {
    const { naturalWidth: width, naturalHeight: height } = image
    if (width * height > MAX_PIXELS) throw new Error('Image dimensions are too large.')
    const scale = shrinkingScale({ width, height }, maxEdge)
    if (scale === 0) throw new Error('Image has invalid dimensions.')
    const blob = await redraw(image, { width, height }, scale, mediaType)
    const data = new Uint8Array(await blob.arrayBuffer())
    return { mediaType, blob, data, originalSize: { x: width, y: height } }
  })
}
