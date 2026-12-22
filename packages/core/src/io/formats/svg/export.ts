import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix, localTransformFromWorld } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

import { computeContentBounds } from '#core/io/formats/raster'
import type { SVGExportOptions } from '#core/io/types'

import { atOrigin, SVGDrawing, type SVGDrawingOptions } from './drawing'
import { drawLayer } from './layer'
import { renderSVGNode, svg, type SVGAttrs, type SVGNode } from './node'
import { round } from './paths'

export { geometryBlobToSVGPath, vectorNetworkToSVGPaths } from './paths'

export type { SVGExportOptions }

function rootElement(
  width: number,
  height: number,
  namespaces: SVGAttrs,
  drawing: SVGDrawing,
  layers: SVGNode[]
): SVGNode {
  const size = { width, height, viewBox: `0 0 ${width} ${height}` }
  return svg('svg', { ...namespaces, ...size }, drawing.defsElement(), ...layers)
}

/** An SVG file of the given layers, cropped to them; null when they draw nothing. */
export function renderNodesToSVG(
  graph: SceneGraph,
  _pageId: string,
  nodeIds: string[],
  { xmlDeclaration = true, colorSpace = 'srgb' }: SVGExportOptions = {}
): string | null {
  const bounds = computeContentBounds(graph, nodeIds)
  if (!bounds) return null

  const drawing = new SVGDrawing(graph, drawLayer, { colorSpace })
  const corner = Matrix.translated(bounds.minX, bounds.minY)
  const layers = nodeIds.flatMap((id) => {
    const node = graph.getNode(id)
    if (!node?.visible) return []
    // A flipped or rotated layer's position is its transformed origin: place it by its world
    // matrix relative to the export's corner, so it lands where the canvas draws it.
    const place = localTransformFromWorld(node, getWorldMatrix(node, graph), corner)
    return drawing.draw({ ...node, ...place }) ?? []
  })
  if (layers.length === 0) return null

  const namespaces = {
    xmlns: 'http://www.w3.org/2000/svg',
    'xmlns:xlink': 'http://www.w3.org/1999/xlink'
  }
  const width = round(bounds.maxX - bounds.minX)
  const height = round(bounds.maxY - bounds.minY)
  const markup = renderSVGNode(rootElement(width, height, namespaces, drawing, layers))
  return xmlDeclaration ? `<?xml version="1.0" encoding="UTF-8"?>\n${markup}` : markup
}

/**
 * One layer as an `<svg>` element sized to its box, for inlining in HTML where the box already
 * places, turns, mirrors, and fades it: the drawing starts at the layer's origin without its
 * rotation, flips, or opacity.
 */
export function renderNodeSVGElement(
  graph: SceneGraph,
  node: SceneNode,
  options: Partial<SVGDrawingOptions> & { idPrefix: string }
): SVGNode | null {
  const drawing = new SVGDrawing(graph, drawLayer, { colorSpace: 'srgb', ...options })
  const layer = drawing.draw(atOrigin(node))
  if (!layer) return null
  // A straight line has no height or width, but its stroke still needs a viewport to draw in.
  const width = Math.max(1, round(node.width))
  const height = Math.max(1, round(node.height))
  return rootElement(width, height, {}, drawing, [layer])
}
