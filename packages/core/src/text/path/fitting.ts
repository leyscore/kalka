import type { DerivedTextGlyph, TextPathData } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import { sampleTextPath, type SampledPath } from './sampling'

type GlyphOrigin = Pick<DerivedTextGlyph, 'x' | 'y'>

/** A scale around the center of the box, then a move. */
interface Similarity {
  scale: number
  dx: number
  dy: number
}

const MAX_ROUNDS = 8

/** The last fit of each text's glyphs: a repaint asks again with the same box and glyphs. */
const fits = new WeakMap<readonly GlyphOrigin[], { box: Rect; fitted: Rect | null }>()

/**
 * The box that lays the curve on its lettering, for the selection to draw. An imported
 * `textPathBox` is some 4% too small for that. The box keeps its proportions, which a resize may
 * have changed along with the lettering's. Null with no glyphs or no curve.
 */
export function fitTextPathBoxToGlyphs(
  data: TextPathData,
  box: Rect,
  glyphs: readonly GlyphOrigin[] | null | undefined
): Rect | null {
  if (!glyphs?.length) return null
  const known = fits.get(glyphs)
  if (known?.box === box) return known.fitted
  const fitted = fitBox(data, box, glyphs)
  fits.set(glyphs, { box, fitted })
  return fitted
}

function fitBox(data: TextPathData, box: Rect, glyphs: readonly GlyphOrigin[]): Rect | null {
  const path = box.width > 0 && box.height > 0 ? sampleTextPath(data, box) : null
  if (!path) return null
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  const curve = {
    xs: path.xs.map((x) => x - centerX),
    ys: path.ys.map((y) => y - centerY)
  }
  const origins = glyphs.map(({ x, y }) => ({ x: x - centerX, y: y - centerY }))

  let fit: Similarity = { scale: 1, dx: 0, dy: 0 }
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const previous = fit
    fit = closerFit(curve, origins, previous)
    const settled =
      Math.abs(fit.scale - previous.scale) < 1e-4 &&
      Math.abs(fit.dx - previous.dx) < 0.05 &&
      Math.abs(fit.dy - previous.dy) < 0.05
    if (settled) break
  }
  const width = box.width * fit.scale
  const height = box.height * fit.scale
  return {
    x: centerX - width / 2 + fit.dx,
    y: centerY - height / 2 + fit.dy,
    width,
    height
  }
}

/** The curve point `fit` lays nearest to a glyph. */
function nearestPoint(
  { xs, ys }: Pick<SampledPath, 'xs' | 'ys'>,
  glyph: GlyphOrigin,
  { scale, dx, dy }: Similarity
): GlyphOrigin {
  let nearest = 0
  let least = Infinity
  for (let index = 0; index < xs.length; index++) {
    const squared =
      (scale * xs[index] + dx - glyph.x) ** 2 + (scale * ys[index] + dy - glyph.y) ** 2
    if (squared >= least) continue
    least = squared
    nearest = index
  }
  return { x: xs[nearest], y: ys[nearest] }
}

function mean(points: readonly GlyphOrigin[]): GlyphOrigin {
  const sum = { x: 0, y: 0 }
  for (const { x, y } of points) {
    sum.x += x
    sum.y += y
  }
  return { x: sum.x / points.length, y: sum.y / points.length }
}

/** The least-squares fit of the curve points nearest the glyphs to those glyphs. */
function closerFit(
  curve: Pick<SampledPath, 'xs' | 'ys'>,
  glyphs: readonly GlyphOrigin[],
  fit: Similarity
): Similarity {
  const points = glyphs.map((glyph) => nearestPoint(curve, glyph, fit))
  const from = mean(points)
  const to = mean(glyphs)
  let spread = 0
  let shared = 0
  points.forEach((point, index) => {
    const x = point.x - from.x
    const y = point.y - from.y
    spread += x * x + y * y
    shared += x * (glyphs[index].x - to.x) + y * (glyphs[index].y - to.y)
  })
  // Glyphs all near one point say nothing of the scale. The bounds come before the move, which
  // has to match the scale in use.
  const free = spread > 1e-6 ? shared / spread : fit.scale
  const scale = Math.min(Math.max(free, 0.5), 2)
  return { scale, dx: to.x - scale * from.x, dy: to.y - scale * from.y }
}
