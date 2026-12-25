import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import {
  dataURLOf,
  decoded,
  fileOf,
  isSeeThrough,
  sheetOf,
  type Sheet
} from '@/app/editor/drawing-services/pixels'
import type { DrawingBrief } from '@/app/editor/generate/paid'
import { pixelsOf } from '@/app/editor/generate/shapes'

import { areaAround, paintedZone, type Area, type Stroke } from './area'

/** The new part fades into the image over this share of the area, so that no seam shows. */
const FADE = 0.025
const FADE_STEPS = 8

const ERASE =
  'Remove everything inside the marked zone, with its shadow and reflections there, and continue the background behind it naturally, as if nothing had ever been there. Match the light, the grain, the focus and the texture around it. Add no new object, text or person. Change nothing outside the zone.'

const change = (wanted: string): string =>
  `Change only what is inside the marked zone, to show this: ${wanted}\n\nMatch the perspective, the scale, the light, the shadows, the focus and the grain of the image around it, so that it looks as if it had always been there. Change nothing outside the zone.`

/** Draws the strokes, each wider by `extra`. */
export function paintStrokes(
  sheet: Sheet | CanvasRenderingContext2D,
  strokes: readonly Stroke[],
  extra = 0
): void {
  sheet.lineCap = 'round'
  sheet.lineJoin = 'round'
  for (const { size, points } of strokes) {
    const [first, ...others] = points
    sheet.lineWidth = size + extra
    sheet.beginPath()
    sheet.moveTo(first.x, first.y)
    // A click without a move is a dot.
    for (const { x, y } of others.length > 0 ? others : points) sheet.lineTo(x, y)
    sheet.stroke()
  }
}

/** Has what is drawn next land where it is in the image, on a sheet that shows only the area. */
function frame(sheet: Sheet, { x, y, width, height }: Rect): void {
  const { canvas } = sheet
  sheet.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
  sheet.translate(-x, -y)
}

/** The area as the model gets it. Past the image, what is near its edge is stretched. */
function shownArea(picture: ImageBitmap, area: Area, size: Size): Sheet {
  const sheet = sheetOf(size)
  sheet.fillStyle = '#fff'
  sheet.fillRect(0, 0, size.width, size.height)
  if (area.width > picture.width || area.height > picture.height) {
    sheet.drawImage(picture, 0, 0, size.width, size.height)
  }
  frame(sheet, area)
  sheet.drawImage(picture, 0, 0)
  return sheet
}

function maskOf(strokes: readonly Stroke[], area: Area, size: Size, fade: number): Sheet {
  const sheet = sheetOf(size)
  sheet.fillStyle = '#000'
  sheet.fillRect(0, 0, size.width, size.height)
  frame(sheet, area)
  sheet.strokeStyle = '#fff'
  // All of what fades is new too, or the edge of what was there would show through.
  paintStrokes(sheet, strokes, fade * 2)
  return sheet
}

/** The strokes, solid where they were painted, and fading out over `fade` around them. */
function fadingStrokes(strokes: readonly Stroke[], area: Rect, fade: number): Sheet {
  const sheet = sheetOf(area)
  frame(sheet, area)
  sheet.strokeStyle = '#000'
  for (let step = 1; step <= FADE_STEPS; step++) {
    // Each narrower stroke adds as much as the one before, up to solid.
    sheet.globalAlpha = 1 / (FADE_STEPS - step + 1)
    paintStrokes(sheet, strokes, fade * 2 * (1 - step / FADE_STEPS))
  }
  return sheet
}

/** A zone of an image to have drawn again, and what puts the answer back in the image. */
export interface Change {
  brief: DrawingBrief
  apply: (drawn: Uint8Array) => Promise<Uint8Array<ArrayBuffer>>
}

/** The zone as whole pixels of the image, so that the new part falls right on them. */
function onPixels({ x, y, width, height, shape }: Area): Area {
  const corner: Vector = { x: Math.round(x), y: Math.round(y) }
  return { ...corner, width: Math.round(width), height: Math.round(height), shape }
}

/**
 * Prepares the change of what is painted: `wanted` comes in its place, or nothing when it is
 * empty. Only the painted zone changes, whatever the model draws around it, and the image keeps
 * its size.
 */
export async function changeOf(
  bytes: Uint8Array,
  strokes: readonly Stroke[],
  wanted: string
): Promise<Change> {
  const picture = await decoded(bytes)
  const zone = paintedZone(strokes, picture)
  if (!zone) throw new Error('Nothing is painted on the image')
  const area = onPixels(areaAround(zone, picture))
  const size = pixelsOf(area.shape)
  const fade = Math.max(2, Math.max(area.width, area.height) * FADE)
  const images = [await dataURLOf(shownArea(picture, area, size))]
  const mask = await dataURLOf(maskOf(strokes, area, size, fade), true)
  const words = wanted.trim()
  return {
    brief: { prompt: words ? change(words) : ERASE, shape: area.shape, sources: { images, mask } },
    async apply(drawn) {
      const answer = await decoded(drawn)
      const patch = fadingStrokes(strokes, area, fade)
      patch.resetTransform()
      patch.globalAlpha = 1
      patch.globalCompositeOperation = 'source-in'
      patch.drawImage(answer, 0, 0, area.width, area.height)
      const seeThrough = isSeeThrough(picture)
      const whole = sheetOf(picture)
      whole.drawImage(picture, 0, 0)
      // What was cut out stays cut out.
      if (seeThrough) whole.globalCompositeOperation = 'source-atop'
      whole.drawImage(patch.canvas, area.x, area.y)
      return fileOf(whole, seeThrough)
    }
  }
}
