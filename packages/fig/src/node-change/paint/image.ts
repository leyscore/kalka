import type { Paint, PaintFilter } from '@kalka/kiwi/fig/codec'
import {
  hasImageFilters,
  imageFilterValue,
  type Fill,
  type ImageFilterKey,
  type ImageFilters,
  type ImageScaleMode
} from '@kalka/scene-graph'

import { bytesToHex, hexToBytes } from '../bytes'

/**
 * The image adjustments both sides have, by their name in records, where saturation is
 * `vibrance`. Brightness, detail and vignette are in neither Figma's panel nor its plugin API.
 */
const ADJUSTMENTS = Object.entries({
  exposure: 'exposure',
  contrast: 'contrast',
  vibrance: 'saturation',
  temperature: 'temperature',
  tint: 'tint',
  highlights: 'highlights',
  shadows: 'shadows'
} satisfies Partial<Record<keyof PaintFilter, ImageFilterKey>>) as [
  keyof PaintFilter,
  ImageFilterKey
][]

/** A paint's adjustments; the container older files have for them knew no contrast. */
function readFilters({ paintFilter, filterColorAdjust }: Paint): ImageFilters | undefined {
  const saved = paintFilter ?? { ...filterColorAdjust, contrast: undefined }
  const filters: ImageFilters = {}
  for (const [name, key] of ADJUSTMENTS) {
    const amount = saved[name]
    if (amount) filters[key] = amount
  }
  return hasImageFilters(filters) ? filters : undefined
}

function writtenFilters(filters: ImageFilters | undefined): PaintFilter | undefined {
  if (!hasImageFilters(filters)) return undefined
  return Object.fromEntries(
    ADJUSTMENTS.map(([name, key]) => [name, imageFilterValue(filters, key)])
  )
}

/** The name of an image or a clip, which records hold as bytes and JSON as numbered bytes. */
function mediaName(media: unknown): string | undefined {
  if (!media || typeof media !== 'object' || !('hash' in media)) return undefined
  const { hash } = media
  if (typeof hash === 'string') return hash || undefined
  if (!hash || typeof hash !== 'object') return undefined
  const bytes = hash instanceof Uint8Array ? hash : Uint8Array.from(Object.values(hash))
  return bytesToHex(bytes) || undefined
}

/**
 * How an image fills its layer. Records call Figma's Crop `STRETCH`, the image stretched over
 * the part of the layer its transform selects; layers and the plugin API call it `CROP`.
 */
function readScaleMode(mode: string | undefined): ImageScaleMode {
  if (mode === 'STRETCH') return 'CROP'
  return mode === 'FIT' || mode === 'TILE' ? mode : 'FILL'
}

/**
 * Reads what only an image or a video paint has. A video has a poster frame besides its clip,
 * which is the image Figma draws in its place.
 */
export function readImage(paint: Paint, fill: Fill): void {
  const isVideo = paint.type === 'VIDEO'
  if (!isVideo && paint.type !== 'IMAGE') return
  const image = mediaName(paint.image)
  const clip = isVideo ? mediaName(paint.video) : undefined
  const filters = readFilters(paint)
  if (image) fill.imageHash = image
  if (clip) fill.videoHash = clip
  if (filters) fill.filters = filters
  fill.imageScaleMode = readScaleMode(paint.imageScaleMode)
}

export function writeImage(fill: Fill, paint: Paint): void {
  const { imageHash, videoHash, imageScaleMode } = fill
  const paintFilter = writtenFilters(fill.filters)
  if (imageHash) paint.image = { hash: hexToBytes(imageHash) }
  if (videoHash) paint.video = { hash: hexToBytes(videoHash) }
  if (imageScaleMode) paint.imageScaleMode = imageScaleMode === 'CROP' ? 'STRETCH' : imageScaleMode
  if (paintFilter) paint.paintFilter = paintFilter
}
