import { drawsImage, type Fill, type SceneNode } from '@kalka/scene-graph'
import { isGradientFill } from '@kalka/scene-graph/gradient'

import type { SVGDrawing } from '#core/io/formats/svg/drawing'

import { gradientServer } from './gradient'
import { imageServer } from './image'
import { patternServer } from './pattern'

/**
 * What `fill` or `stroke` takes to paint `node` with a paint: a color, or a reference to the
 * paint server this adds to the drawing. Null for a paint that is hidden or has nothing to show.
 */
export function paintValue(paint: Fill, node: SceneNode, drawing: SVGDrawing): string | null {
  if (!paint.visible) return null
  if (paint.type === 'SOLID') return drawing.color(paint.color, paint.opacity)
  const server = paintServer(paint, node, drawing)
  return server && drawing.define(server)
}

function paintServer(paint: Fill, node: SceneNode, drawing: SVGDrawing) {
  if (isGradientFill(paint.type)) return gradientServer(paint, node, drawing)
  if (drawsImage(paint)) return imageServer(paint, node, drawing)
  return paint.type === 'PATTERN' ? patternServer(paint, node, drawing) : null
}
