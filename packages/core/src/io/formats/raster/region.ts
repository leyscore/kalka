import type { CanvasKit } from 'canvaskit-wasm'

import type { Color } from '@kalka/scene-graph'

import { withSpareRenderer } from '#core/canvas/renderer/spare'

import { drawRegionToImage, type PageRegion } from './render'

/**
 * A PNG of everything a page draws inside `bounds`, over `pageColor`, or white. Two states of one
 * region drawn with the same bounds and scale line up pixel for pixel.
 */
export const renderRegionToImage = (
  ck: CanvasKit,
  region: PageRegion,
  pageColor?: Color
): Promise<Uint8Array | null> =>
  withSpareRenderer(ck, async (renderer) => {
    if (pageColor) renderer.pageColor = pageColor
    await renderer.loadFonts()
    const { graph, pageId } = region
    await renderer.prepareForExport(graph, pageId, graph.getNode(pageId)?.childIds ?? [])
    return drawRegionToImage(renderer, region)
  })
