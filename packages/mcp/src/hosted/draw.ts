import { rasterPage } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import type { DrawLayers } from '#mcp/hosted/session'

/** A page for a browser to draw: its HTML, with every asset inline, and the image it makes. */
export interface CaptureRequest {
  html: string
  /** CSS pixels. */
  width: number
  height: number
  /** Device pixels to a CSS pixel. */
  scale: number
  format: 'PNG' | 'JPG'
  /** JPEG quality, 0 to 100. */
  quality?: number
}

/** Draws a page in a browser and returns the image bytes, or null when it could not. */
export type CapturePage = (request: CaptureRequest) => Promise<Uint8Array | null>

/**
 * Draws a document's layers as the canvas does, without an editor: their standalone HTML export,
 * fonts and images inline, captured by a browser (Cloudflare Browser Rendering on a server).
 */
export function drawWithBrowser(graph: SceneGraph, capture: CapturePage): DrawLayers {
  return async (nodeIds, options) => {
    const scale = options.scale ?? 1
    const page = await rasterPage(graph, nodeIds, { assets: 'inline', fonts: 'assets', scale })
    if (!page) return null
    return capture({
      html: page.html,
      width: page.width,
      height: page.height,
      scale,
      format: options.format === 'JPG' ? 'JPG' : 'PNG',
      quality: options.quality
    })
  }
}
