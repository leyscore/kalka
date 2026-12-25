import type { NodePrinter, NodeRasterizer, NodeRasterRequest } from '@kalka/core/io'
import { fontManager } from '@kalka/core/text'
import { rasterDocument, readClipFrames } from '@kalka/vue'

import { isTauri } from '@/app/tauri/env'

import { drawInPage, isFromCode } from './in-page'

type DesktopRenderCommand = 'render_html_image' | 'render_html_pdf'

/** Layers to draw as a page of their own, with what else the drawing depends on. */
type DrawnLayers = Pick<NodeRasterRequest, 'graph' | 'nodeIds'>

/**
 * A standalone page of the layers, `scale` being that of an image; null for nothing to draw. One
 * that `plays` carries the layers' animations.
 */
export async function pageOf({ graph, nodeIds }: DrawnLayers, scale?: number, plays = false) {
  await readClipFrames(
    graph,
    nodeIds.map((id) => graph.getNode(id))
  )
  const fonts = fontManager.browserFacesFor(graph.interVersion)
  return rasterDocument(graph, nodeIds, fonts, scale, plays)
}

/** Null, for the fallback to draw instead, when the browser fails to. */
async function orFallback(draw: () => Promise<Uint8Array | null>): Promise<Uint8Array | null> {
  try {
    return await draw()
  } catch (error) {
    console.warn('[export] Drawing with the browser failed; using the fallback instead.', error)
    return null
  }
}

/**
 * Builds a standalone page of the layers and has the desktop app draw it in a hidden window.
 * Null in the web build, for an empty selection, or when the desktop cannot draw it.
 */
async function drawInDesktop(
  command: DesktopRenderCommand,
  { graph, nodeIds, ...options }: DrawnLayers & Partial<NodeRasterRequest>
): Promise<Uint8Array | null> {
  if (!isTauri()) return null
  return orFallback(async () => {
    // An image snaps strokes to device pixels; a PDF keeps them as drawn.
    const page = await pageOf(
      { graph, nodeIds },
      command === 'render_html_image' ? options.scale : undefined
    )
    if (!page) return null
    const { invoke } = await import('@tauri-apps/api/core')
    const bytes = await invoke<Uint8Array | number[] | null>(command, {
      request: { ...options, html: page.html, width: page.width, height: page.height }
    })
    return bytes ? new Uint8Array(bytes) : null
  })
}

/**
 * Draws layers for an image export with the browser, as the canvas draws them: the desktop app
 * renders a standalone page of the layers in a hidden window and captures it. `.fig` thumbnails
 * come the same way. In the web build, and for WebP, the app itself draws those of a page written
 * as HTML. The rest, and images too large to capture, fall back to CanvasKit.
 */
export const domRasterize: NodeRasterizer = async (request) => {
  const { graph, pageId: _pageId, ...options } = request
  if (request.format !== 'WEBP') {
    const captured = await drawInDesktop('render_html_image', { graph, ...options })
    if (captured) return captured
  }
  if (!isFromCode(request)) return null
  return orFallback(async () => {
    const page = await pageOf(request, request.scale)
    return page && drawInPage(page, request)
  })
}

/**
 * Prints layers to PDF with the browser, as the canvas draws them, in the desktop app's hidden
 * window. The web build falls back to jsPDF.
 */
export const domPrintPDF: NodePrinter = (request) =>
  drawInDesktop('render_html_pdf', { graph: request.graph, nodeIds: request.nodeIds })

/** What an export draws with when the browser can do it by itself. */
export const BROWSER_DRAWING = { rasterize: domRasterize, printPDF: domPrintPDF }
