import type { CanvasKit } from 'canvaskit-wasm'

import type { Color, SceneGraph } from '@kalka/scene-graph'
import type { VisualBounds } from '@kalka/scene-graph/geometry'

import { SkiaRenderer } from '#core/canvas'

import { drawRegionToImage } from './render'

export interface RegionRenderOptions {
  /** What shows behind the page's layers, unless the live canvas's page colour. */
  pageColor?: Color
}

/**
 * A PNG of everything a page draws inside `bounds`, over the page colour. Two states of one
 * region drawn with the same bounds and scale line up pixel for pixel.
 *
 * Each call makes its own renderer. A renderer remembers what it drew by layer id, so drawing a
 * past state of live layers with the editor's would leave that geometry on the live canvas.
 */
export async function renderRegionToImage(
  ck: CanvasKit,
  graph: SceneGraph,
  pageId: string,
  bounds: VisualBounds,
  scale: number,
  { pageColor }: RegionRenderOptions = {}
): Promise<Uint8Array | null> {
  const surface = ck.MakeSurface(1, 1)
  if (!surface) return null
  const renderer = new SkiaRenderer(ck, surface)
  try {
    if (pageColor) renderer.pageColor = pageColor
    await renderer.loadFonts()
    const shown = graph.getNode(pageId)?.childIds ?? []
    await renderer.prepareForExport(graph, pageId, shown)
    return drawRegionToImage(ck, renderer, graph, pageId, bounds, scale)
  } finally {
    renderer.destroy()
  }
}
