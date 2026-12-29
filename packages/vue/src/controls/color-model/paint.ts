import { pick } from 'es-toolkit/object'

import type { Fill, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

/** The stroke is as see-through as the color put on it. */
export function applySolidStrokeColor(color: Color): Partial<Stroke> {
  return { color, opacity: color.a }
}

/**
 * The solid paint in another color. A new alpha, as the picker's slider gives, sets the opacity
 * too. A color with the alpha there was leaves the opacity, which the paint has of its own.
 */
export function applySolidFillColor(fill: Fill, color: Color): Fill {
  return { ...fill, color, opacity: color.a === fill.color.a ? fill.opacity : color.a }
}

/**
 * The stroke drawn with another paint. Its line stays (weight, side, caps, joins, dashes) while
 * every paint field is the new paint's, so nothing of the old paint is left behind.
 */
export function applyStrokePaint(stroke: Stroke, paint: Fill): Stroke {
  const { cap, join, dashPattern } = stroke
  return {
    ...paint,
    ...pick(stroke, ['weight', 'align']),
    ...(cap !== undefined && { cap }),
    ...(join !== undefined && { join }),
    ...(dashPattern && { dashPattern: [...dashPattern] })
  }
}
