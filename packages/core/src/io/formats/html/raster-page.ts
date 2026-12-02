import type { SceneGraph } from '@kalka/scene-graph'

import { computeContentBounds } from '#core/io/formats/raster/render'
import type { ExportAsset, HTMLExportOptions } from '#core/io/types'

import { renderNodesToHTML } from './index'

/**
 * The page moved so the image starts where the layers' ink does. The page draws the layers from
 * the corner of their boxes, but shadows, outer strokes and overflowing children can reach above
 * or left of them, which the image includes: without the move they would be cut off and the
 * layers drawn too high or too far left.
 */
export function placeInBounds(
  html: string,
  graph: SceneGraph,
  nodeIds: readonly string[],
  bounds: { minX: number; minY: number }
): string {
  let minX = Infinity
  let minY = Infinity
  for (const id of nodeIds) {
    const node = graph.getNode(id)
    if (!node) continue
    const parent = node.parentId ? graph.getAbsolutePosition(node.parentId) : { x: 0, y: 0 }
    minX = Math.min(minX, parent.x + node.x)
    minY = Math.min(minY, parent.y + node.y)
  }
  const dx = Number.isFinite(minX) ? minX - bounds.minX : 0
  const dy = Number.isFinite(minY) ? minY - bounds.minY : 0
  if (dx === 0 && dy === 0) return html
  const style = `<style>body{position:relative;left:${dx}px;top:${dy}px}</style>`
  return html.replace('</head>', `${style}</head>`)
}

/** A page a browser draws layers from, sized to their ink, as the canvas draws them. */
export interface RasterPage {
  html: string
  assets: ExportAsset[]
  /** CSS pixels. */
  width: number
  height: number
}

/**
 * The standalone HTML export of layers, placed and sized so a browser screenshot of the page at
 * `width` × `height` is the image of the layers. `scale` is the device pixel ratio it is drawn
 * at; PDF pages leave it out. Null when the layers draw nothing.
 */
export async function rasterPage(
  graph: SceneGraph,
  nodeIds: readonly string[],
  options: {
    scale?: number
    assets: NonNullable<HTMLExportOptions['assets']>
    fonts: NonNullable<HTMLExportOptions['fonts']>
  },
  fileName?: string
): Promise<RasterPage | null> {
  const bounds = computeContentBounds(graph, [...nodeIds])
  if (!bounds) return null
  const { html, assets } = await renderNodesToHTML(
    graph,
    [...nodeIds],
    {
      html: 'standalone',
      assets: options.assets,
      fonts: options.fonts,
      pretty: false,
      // An image snaps strokes to device pixels; a PDF keeps them as drawn.
      hairlineScale: options.scale
    },
    fileName
  )
  return {
    html: placeInBounds(html, graph, nodeIds, bounds),
    assets,
    width: Math.max(1, Math.ceil(bounds.maxX - bounds.minX)),
    height: Math.max(1, Math.ceil(bounds.maxY - bounds.minY))
  }
}
