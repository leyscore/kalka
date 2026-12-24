import type { Rect, Vector } from '@kalka/scene-graph/primitives'

/** How an SVG's own coordinates land in the box it is drawn in. */
export interface SVGViewport {
  /** The part of the drawing's own coordinates that is shown. */
  shown: Rect
  scale: Vector
  /** The room left before it in the box. */
  margin: Vector
}
