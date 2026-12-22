import { boundedImageScale, IMAGE_ATTACHMENT_MAX_EDGE } from '@/app/ai/attachment/image/scale'
import {
  isImageAttachmentMediaType,
  type ImageAttachmentMediaType,
  type PreparedImageAttachment
} from '@/app/ai/attachment/image/types'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const MAX_PIXELS = 40_000_000
/** The square an SVG without its own size is drawn into, in pixels. */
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

/** Whether a file is an SVG image, which some systems report without a media type. */
export function isSVGFile({ type, name }: File): boolean {
  return type === 'image/svg+xml' || (!type && /\.svg$/i.test(name))
}

/** Whether a file can be attached as an image, as it is or after drawing an SVG as PNG. */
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
  source: { width: number; height: number },
  scale: number,
  mediaType: ImageAttachmentMediaType
) {
  const canvas = document.createElement('canvas')
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error(FAILED)
  context.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mediaType, mediaType === 'image/png' ? undefined : 0.88)
  })
  if (!blob) throw new Error(FAILED)
  return { blob, width, height }
}

/**
 * An SVG drawn as a PNG, since vision models take raster images. Its longer edge is drawn at the
 * attachment size, so small icons stay sharp.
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
    const { blob } = await redraw(image, { width, height }, scale, 'image/png')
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
    const { naturalWidth: originalWidth, naturalHeight: originalHeight } = image
    if (originalWidth * originalHeight > MAX_PIXELS) {
      throw new Error('Image dimensions are too large.')
    }
    const scale = boundedImageScale(originalWidth, originalHeight, maxEdge)
    if (scale === 0) throw new Error('Image has invalid dimensions.')
    const source = { width: originalWidth, height: originalHeight }
    const drawn = await redraw(image, source, scale, mediaType)
    const data = new Uint8Array(await drawn.blob.arrayBuffer())
    return { ...drawn, data, mediaType, originalWidth, originalHeight }
  })
}
