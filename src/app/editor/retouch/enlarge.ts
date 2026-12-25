import type { Size } from '@kalka/scene-graph/primitives'

import {
  dataURLOf,
  decoded,
  fileOf,
  isSeeThrough,
  onWhite,
  sheetOf
} from '@/app/editor/drawing-services/pixels'
import { jsonRequest, type DrawingRequest } from '@/app/editor/drawing-services/request'

import type { Retouching } from './service'

/** How many times larger an image can be made. */
export type Enlargement = 2 | 4
export const ENLARGEMENTS: readonly Enlargement[] = [2, 4]

const PATIENCE_MS = 300_000
/** Larger ones would not fit in what a graphics card holds, nor in what a service may answer. */
const LONGEST_SIDE = 8192
const MOST_PIXELS = 24_000_000

/** In US dollars for a million pixels of the result, in December 2026. */
const PRICE = 0.001

export const enlarged = ({ width, height }: Size, factor: Enlargement): Size => ({
  width: width * factor,
  height: height * factor
})

export function canEnlarge(image: Size, factor: Enlargement): boolean {
  const { width, height } = enlarged(image, factor)
  return Math.max(width, height) <= LONGEST_SIDE && width * height <= MOST_PIXELS
}

export function enlargementPrice(image: Size, factor: Enlargement): number {
  const { width, height } = enlarged(image, factor)
  return (width * height * PRICE) / 1_000_000
}

function enlargementRequest(url: string, factor: Enlargement): DrawingRequest {
  return {
    endpoint: 'https://fal.run/fal-ai/seedvr/upscale/image',
    patienceMs: PATIENCE_MS,
    ...jsonRequest({
      image_url: url,
      upscale_mode: 'factor',
      upscale_factor: factor,
      output_format: 'jpg'
    })
  }
}

/**
 * Gives an enlarged picture, drawn on white, the transparency of the one it was made from. Where
 * that is partial, the white that shows through is taken out of the color.
 */
function cutOutAgain(answer: ImageBitmap, original: ImageBitmap): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height } = answer
  const outline = sheetOf(answer)
  outline.drawImage(original, 0, 0, width, height)
  const { data: kept } = outline.getImageData(0, 0, width, height)
  const sheet = sheetOf(answer)
  sheet.drawImage(answer, 0, 0)
  const pixels = sheet.getImageData(0, 0, width, height)
  const { data } = pixels
  for (let at = 0; at < data.length; at += 4) {
    const alpha = kept[at + 3]
    data[at + 3] = alpha
    if (alpha === 0 || alpha === 255) continue
    const white = 255 - alpha
    for (let color = at; color < at + 3; color++)
      data[color] = ((data[color] - white) * 255) / alpha
  }
  sheet.putImageData(pixels, 0, 0)
  return fileOf(sheet, true)
}

/** How an image is asked to be enlarged, and what is made of the answer. */
export async function enlargementOf(bytes: Uint8Array, factor: Enlargement): Promise<Retouching> {
  const picture = await decoded(bytes)
  if (!canEnlarge(picture, factor)) throw new Error('This image is too large already')
  return {
    request: enlargementRequest(await dataURLOf(onWhite(picture)), factor),
    async apply(drawn) {
      const answer = await decoded(drawn)
      return isSeeThrough(picture) ? cutOutAgain(answer, picture) : drawn
    }
  }
}
