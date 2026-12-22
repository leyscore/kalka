import { pick } from 'es-toolkit/object'

import type { Fill, Stroke } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

/** A solid paint keeps its opacity in step with its color's alpha. */
export function applySolidStrokeColor(color: Color): Partial<Stroke> {
  return { color, opacity: color.a }
}

export function applySolidFillColor(fill: Fill, color: Color): Fill {
  return { ...fill, color, opacity: color.a }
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
