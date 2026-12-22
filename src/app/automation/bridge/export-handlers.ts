import { fromUint8Array } from 'js-base64'

import type { RasterExportFormat } from '@kalka/core/io'
import { selectionToJSX } from '@kalka/design-jsx'
import { sceneNodesToTailwindJSX } from '@kalka/dom-css/export'

import type { AutomationTarget } from '@/app/automation/bridge/target'
import type { EditorStore } from '@/app/editor/active-store'

/**
 * An image of layers, null when there is nothing in them to draw. The browser's canvas draws
 * first, then the document's CanvasKit renderer, which exists only once a WebGL surface does;
 * without either, this throws, as an empty image would say the layers are empty.
 */
export async function renderAutomationImage(
  store: EditorStore,
  ...drawing: Parameters<EditorStore['renderExportImage']>
): Promise<Uint8Array | null> {
  const image = await store.renderExportImage(...drawing)
  if (image || store.renderer) return image
  throw new Error(
    'This document has no canvas renderer, so it cannot be exported as an image: the canvas could not draw these layers, and CanvasKit has not started or could not create a WebGL surface'
  )
}

interface ExportRequest {
  nodeIds?: string[]
  scope?: 'page'
  scale?: number
  format?: string
}

/** The layers a request is for: those it names, the whole page, or else the selection. */
function requestedLayers({ store, pageId }: AutomationTarget, request: ExportRequest): string[] {
  if (request.nodeIds) return request.nodeIds
  const page = () => store.graph.getChildren(pageId).map(({ id }) => id)
  return request.scope === 'page' ? page() : [...store.state.selectedIds]
}

export async function exportImage(target: AutomationTarget, args: unknown) {
  const request = args as ExportRequest
  const { scale = 1, format = 'PNG' } = request
  const ids = requestedLayers(target, request)
  if (ids.length === 0) throw new Error('No nodes to export')
  const image = await renderAutomationImage(target.store, ids, scale, format as RasterExportFormat)
  if (!image) throw new Error('The renderer returned no image for these layers')
  return { base64: fromUint8Array(image), mimeType: `image/${format.toLowerCase()}` }
}

/** JSX of the layers named, or of the whole page, with Tailwind classes when `style` asks. */
export function exportJSX({ store: { graph }, pageId }: AutomationTarget, args: unknown) {
  const { nodeIds, style } = args as { nodeIds?: string[]; style?: string }
  const ids = nodeIds ?? graph.getNode(pageId)?.childIds ?? []
  const tailwind = style === 'tailwind'
  return { jsx: tailwind ? sceneNodesToTailwindJSX(graph, ids) : selectionToJSX(ids, graph) }
}
