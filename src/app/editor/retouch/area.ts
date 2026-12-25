import { clamp } from 'es-toolkit'

import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import { IMAGE_SHAPES, pixelsOf, type ImageShape } from '@/app/editor/generate/shapes'

/** One stroke of the brush, in pixels of the image. */
export interface Stroke {
  size: number
  points: Vector[]
}

/** The part of an image a model is shown, which it draws again. */
export interface Area extends Rect {
  shape: ImageShape
}

/** What surrounds the painted zone tells the model how to blend in. */
const SURROUNDINGS = 1.6
const SMALLEST = 512

/** What the strokes cover of the image; null when they are all beside it. */
export function paintedZone(strokes: readonly Stroke[], image: Size): Rect | null {
  const marks = strokes.flatMap(({ size, points }) =>
    points.map(({ x, y }) => ({ x, y, reach: size / 2 }))
  )
  if (marks.length === 0) return null
  const edge = (side: number[], largest: number, pick: (...values: number[]) => number) =>
    clamp(
      side.reduce((best, value) => pick(best, value)),
      0,
      largest
    )
  const left = edge(
    marks.map(({ x, reach }) => x - reach),
    image.width,
    Math.min
  )
  const right = edge(
    marks.map(({ x, reach }) => x + reach),
    image.width,
    Math.max
  )
  const top = edge(
    marks.map(({ y, reach }) => y - reach),
    image.height,
    Math.min
  )
  const bottom = edge(
    marks.map(({ y, reach }) => y + reach),
    image.height,
    Math.max
  )
  if (right <= left || bottom <= top) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The smallest size in `ratio` that holds `size`. */
function holding({ width, height }: Size, ratio: number): Size {
  const wide = Math.max(width, height * ratio)
  return { width: wide, height: wide / ratio }
}

/** Where a length starts to be centered on another, without leaving the image when it fits. */
function start(middle: number, length: number, whole: number): number {
  const space = whole - length
  return space < 0 ? space / 2 : clamp(middle - length / 2, 0, space)
}

/**
 * The part of the image to have drawn again for a zone: the zone and what surrounds it, in a
 * shape every model draws. It goes past the image only when no shape can hold the zone within.
 */
export function areaAround(zone: Rect, image: Size): Area {
  const wanted = {
    width: Math.max(zone.width * SURROUNDINGS, SMALLEST),
    height: Math.max(zone.height * SURROUNDINGS, SMALLEST)
  }
  const candidates = IMAGE_SHAPES.map((shape) => {
    const pixels = pixelsOf(shape)
    const ratio = pixels.width / pixels.height
    const size = holding(wanted, ratio)
    const shrink = Math.min(1, image.width / size.width, image.height / size.height)
    const shrunk = { width: size.width * shrink, height: size.height * shrink }
    const fits = shrunk.width >= zone.width && shrunk.height >= zone.height
    const kept = fits ? shrunk : holding(zone, ratio)
    return { shape, fits, shrink, ...kept, surface: kept.width * kept.height }
  })
  const best = candidates.reduce((a, b) => {
    if (a.fits !== b.fits) return a.fits ? a : b
    if (a.fits && a.shrink !== b.shrink) return a.shrink > b.shrink ? a : b
    return b.surface < a.surface ? b : a
  })
  const { shape, width, height } = best
  return {
    shape,
    x: start(zone.x + zone.width / 2, width, image.width),
    y: start(zone.y + zone.height / 2, height, image.height),
    width,
    height
  }
}
