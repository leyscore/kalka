import type { Fill } from './paint'

export type StrokeCap = 'NONE' | 'ROUND' | 'SQUARE' | `ARROW_${'LINES' | 'EQUILATERAL'}`
export type StrokeJoin = 'MITER' | 'BEVEL' | 'ROUND'

/** What an outline is painted with, how thick it is and on which side of the edge. */
export interface Stroke extends Fill {
  align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
  weight: number
  dashPattern?: number[]
  cap?: StrokeCap
  join?: StrokeJoin
}

/**
 * A point of a variable-width stroke, as Figma's `VariableWidthPoint`: `position` runs from 0 to
 * 1 along each subpath by length, `ascent` and `descent` are how far the stroke reaches on the
 * left and right of the path looking along it, as fractions of the stroke weight (a uniform
 * stroke is 0.5 on each side). Widths between points are interpolated smoothly.
 */
export interface StrokeWidthPoint {
  position: number
  ascent: number
  descent: number
}

/** How a brush draws a stroke: one shape bent along the path, or copies dropped along it. */
export type StrokeBrushType = 'STRETCH' | 'SCATTER'

/**
 * A stroke drawn with a brush, as Figma Draw's brushes. `id` names one of Kalka's own brushes;
 * a scatter brush drops a copy every `gap` stroke weights, varied by `sizeJitter` and
 * `angularJitter` (0–1), `wiggle` (stroke weights off the path) and `rotation` (degrees), the
 * same way each time for one `seed`. A stretch brush can run backwards (`reverse`).
 */
export interface StrokeBrush {
  type: StrokeBrushType
  id: string
  gap: number
  wiggle: number
  sizeJitter: number
  angularJitter: number
  rotation: number
  reverse: boolean
  seed: number
}
