import type { Canvas } from 'canvaskit-wasm'

import type { SceneGraph } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer'

export function renderSceneToCanvas(
  r: Pick<
    SkiaRenderer,
    'worldViewport' | 'viewportImageRendering' | 'renderNode' | 'useDocumentFonts'
  >,
  canvas: Canvas,
  graph: SceneGraph,
  pageId: string
): void {
  r.useDocumentFonts(graph)
  const prevViewport = r.worldViewport
  const previewMode = r.viewportImageRendering
  r.viewportImageRendering = false
  r.worldViewport = { x: -1e9, y: -1e9, w: 2e9, h: 2e9 }
  try {
    const pageNode = graph.getNode(pageId)
    if (pageNode) {
      for (const childId of pageNode.childIds) r.renderNode(canvas, graph, childId, {})
    }
  } finally {
    r.worldViewport = prevViewport
    r.viewportImageRendering = previewMode
  }
}
