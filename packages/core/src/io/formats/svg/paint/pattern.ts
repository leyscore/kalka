import {
  patternSource,
  patternTileCopies,
  patternTileLayout,
  type Fill,
  type SceneNode
} from '@kalka/scene-graph'

import type { SVGDrawing } from '#core/io/formats/svg/drawing'
import { svg, type SVGNode } from '#core/io/formats/svg/node'
import { round } from '#core/io/formats/svg/paths'

/**
 * A pattern paint's server: one tile that draws the source layer at each copy, repeated from the
 * layer's origin as the canvas repeats it.
 */
export function patternServer(fill: Fill, node: SceneNode, drawing: SVGDrawing): SVGNode | null {
  const source = patternSource(drawing.graph, node, fill)
  const drawn = source && drawing.drawRepeated(source)
  if (!drawn) return null

  const layout = patternTileLayout(source, fill)
  const scale = round(layout.scale)
  const copies = patternTileCopies(source, layout).map(({ x, y }) =>
    svg('g', { transform: `translate(${round(x)} ${round(y)}) scale(${scale})` }, drawn)
  )
  const tile = { width: round(layout.rect.width), height: round(layout.rect.height) }
  return svg(
    'pattern',
    { id: drawing.nextId('pat'), patternUnits: 'userSpaceOnUse', ...tile },
    svg('g', { opacity: fill.opacity < 1 ? round(fill.opacity) : undefined }, ...copies)
  )
}
