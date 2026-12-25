import { fromUint8Array } from 'js-base64'

import type { Size } from '@kalka/scene-graph/primitives'

/** What a picture is drawn on, out of the page. */
export type Sheet = OffscreenCanvasRenderingContext2D

/** Good enough that a photo saved again looks the same. */
const PHOTO_QUALITY = 0.95
/** Transparency is looked for on a small copy, which is enough to see any that matters. */
const SAMPLE = 256

export function sheetOf({ width, height }: Size): Sheet {
  const sheet = new OffscreenCanvas(Math.round(width), Math.round(height)).getContext('2d')
  if (!sheet) throw new Error('This browser cannot draw images')
  sheet.imageSmoothingQuality = 'high'
  return sheet
}

/** The picture a file holds; a file that is none is refused in plain words. */
export async function decoded(bytes: Uint8Array): Promise<ImageBitmap> {
  const picture = await createImageBitmap(new Blob([bytes.slice()])).catch(() => null)
  if (!picture) throw new Error('This image cannot be read')
  return picture
}

export function isSeeThrough(picture: ImageBitmap): boolean {
  const scale = Math.min(1, SAMPLE / Math.max(picture.width, picture.height))
  const size = {
    width: Math.max(1, picture.width * scale),
    height: Math.max(1, picture.height * scale)
  }
  const sheet = sheetOf(size)
  const { width, height } = sheet.canvas
  sheet.drawImage(picture, 0, 0, width, height)
  const { data } = sheet.getImageData(0, 0, width, height)
  for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] < 255) return true
  return false
}

export async function fileOf(sheet: Sheet, seeThrough: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const type = seeThrough ? 'image/png' : 'image/jpeg'
  const file = await sheet.canvas.convertToBlob({ type, quality: PHOTO_QUALITY })
  return new Uint8Array(await file.arrayBuffer())
}

/** The sheet as services take it, within the request itself. */
export async function dataURLOf(sheet: Sheet, seeThrough = false): Promise<string> {
  const type = seeThrough ? 'image/png' : 'image/jpeg'
  return `data:${type};base64,${fromUint8Array(await fileOf(sheet, seeThrough))}`
}

/** The picture on white, for services that take no transparency. */
export function onWhite(picture: ImageBitmap): Sheet {
  const sheet = sheetOf(picture)
  sheet.fillStyle = '#fff'
  sheet.fillRect(0, 0, picture.width, picture.height)
  sheet.drawImage(picture, 0, 0)
  return sheet
}
