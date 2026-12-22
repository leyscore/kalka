import type { Color } from '@kalka/scene-graph/primitives'

/** A visible, opaque paint of one color; the color's own alpha still counts. */
export const solidPaint = (color: Color) => ({
  type: 'SOLID' as const,
  color,
  opacity: 1,
  visible: true
})
