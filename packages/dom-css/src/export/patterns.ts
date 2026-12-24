import {
  patternSource,
  patternTileCopies,
  patternTileLayout,
  type Fill,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { VectorElementRenderer } from './projection'
import { svgElement, svgImage, thousandths } from './svg'

/** A pattern's tile as a CSS image, and the size it draws at. */
export interface PatternTile {
  image: string
  size: string
}

/**
 * What a pattern fill repeats: a tile drawing its source layer, from the SVG export, at each place
 * the tile holds a copy. Null when there is no source to draw.
 */
export function patternTile(
  graph: SceneGraph,
  node: SceneNode,
  fill: Fill,
  vectorElement: VectorElementRenderer
): PatternTile | null {
  const source = patternSource(graph, node, fill)
  if (!source) return null
  // The source draws wherever a pattern repeats it, hidden or not, as Figma's sources usually are.
  const drawn = vectorElement(graph, { ...source, visible: true, opacity: 1, rotation: 0 })
  if (drawn?.tagName !== 'svg') return null
  const layout = patternTileLayout(source, fill)
  const width = thousandths(layout.rect.width)
  const height = thousandths(layout.rect.height)
  if (Math.min(width, height) <= 0) return null
  const copy = svgElement('svg', { ...drawn.attrs, overflow: 'visible' }, drawn.children)
  const copies = patternTileCopies(source, layout).map(({ x, y }) => {
    const transform = `translate(${thousandths(x)} ${thousandths(y)}) scale(${thousandths(layout.scale)})`
    return svgElement('g', { transform }, [copy])
  })
  const group = svgElement('g', {}, copies)
  if (fill.opacity < 1) group.attrs.opacity = String(thousandths(fill.opacity))
  return {
    image: svgImage({ left: 0, top: 0, width, height }, group),
    size: `${width}px ${height}px`
  }
}
