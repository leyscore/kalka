import type { DerivedTextGlyph, TextPathData } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import { nearestArcPoint, pointAtArc, sampleTextPath, type SampledPath } from './sampling'

const BAND_STEPS = 48
/** The band's extents, in font sizes: past the first and last glyphs, above and below the curve. */
const END_ROOM = 0.3
const CAP_HEIGHT = 0.72
const DESCENT = 0.14

/** A glyph on the curve: how far along it is, and which way is up for it. */
interface Standing {
  s: number
  upX: number
  upY: number
}

/**
 * The stretch of the curve that glyphs cover. On a closed one, it is all but the widest gap
 * between two neighbours, and may end past the curve's length when it crosses its start.
 */
function coveredArc(standing: Standing[], { length, closed }: SampledPath): [number, number] {
  const stops = standing.map(({ s }) => s).toSorted((a, b) => a - b)
  const first = stops[0]
  const last = stops[stops.length - 1]
  let arc: [number, number] = [first, last]
  if (!closed) return arc
  let widest = first + length - last
  for (let index = 1; index < stops.length; index++) {
    const gap = stops[index] - stops[index - 1]
    if (gap <= widest) continue
    widest = gap
    arc = [stops[index], stops[index - 1] + length]
  }
  return arc
}

/** The glyph nearest along the curve, either way round a closed one. */
function nearestStanding(
  standing: Standing[],
  s: number,
  { length, closed }: SampledPath
): Standing {
  const distance = (glyph: Standing) => {
    const along = Math.abs(glyph.s - s)
    return closed ? Math.min(along, length - along) : along
  }
  return standing.reduce((nearest, glyph) =>
    distance(glyph) < distance(nearest) ? glyph : nearest
  )
}

/**
 * A band that follows the lettering along its curve, for the selection to draw, as the points
 * `[x0, y0, x1, y1, …]` of a polygon in the layer's coordinates: out along the capitals, back
 * along the descenders. `sampled` is the curve when the caller has it. Null with no glyphs or
 * no curve.
 */
export function pathTextSelectionBand(
  data: TextPathData,
  box: Rect,
  glyphs: readonly Pick<DerivedTextGlyph, 'x' | 'y' | 'fontSize' | 'rotation'>[] | null | undefined,
  sampled?: SampledPath | null
): number[] | null {
  if (!glyphs?.length) return null
  const path = sampled ?? sampleTextPath(data, box)
  const fontSize = glyphs.reduce((size, glyph) => Math.max(size, glyph.fontSize || 0), 0)
  if (!path || fontSize <= 0) return null

  const standing = glyphs.map(({ x, y, rotation = 0 }) => ({
    s: nearestArcPoint(path, x, y).s,
    upX: -Math.sin(rotation),
    upY: -Math.cos(rotation)
  }))
  const [first, last] = coveredArc(standing, path)
  const start = first - fontSize * END_ROOM
  // Once round at most, so the band of a full circle does not cover itself.
  const span = Math.min(last + fontSize * END_ROOM - start, path.length)

  const top: number[] = []
  const bottom: number[] = []
  for (let step = 0; step <= BAND_STEPS; step++) {
    const { x, y, tx, ty, s } = pointAtArc(path, start + (span * step) / BAND_STEPS)
    // Up as the glyph there stands. All of them averaged would point nowhere round a circle.
    const { upX, upY } = nearestStanding(standing, s, path)
    const side = tx * upY - ty * upX < 0 ? -1 : 1
    const normalX = -ty * side
    const normalY = tx * side
    top.push(x + normalX * fontSize * CAP_HEIGHT, y + normalY * fontSize * CAP_HEIGHT)
    bottom.unshift(x - normalX * fontSize * DESCENT, y - normalY * fontSize * DESCENT)
  }
  return [...top, ...bottom]
}
