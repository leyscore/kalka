import { renderNodesToImage } from '@kalka/core/io'

import type { NodePresentation } from '@/app/ai/attachment/presentation/types'
import type { ReferencedNode } from '@/app/ai/chat/context'
import type { EditorStore } from '@/app/editor/active-store'

/** The longest edge of a layer's picture, in pixels. */
const SNAPSHOT_EDGE = 320

/** Pictures a layer sent with a message as it is now, or nothing once it is gone. */
export function snapshotNode(
  { renderer, graph, state }: EditorStore,
  messageId: string,
  { id: nodeId, name, type }: ReferencedNode
): NodePresentation | null {
  const layer = graph.getNode(nodeId)
  if (!renderer || !layer) return null
  const { width, height } = layer
  const png = renderNodesToImage(renderer.ck, renderer, graph, state.currentPageId, [nodeId], {
    scale: SNAPSHOT_EDGE / Math.max(width, height, 1),
    format: 'PNG'
  })
  if (!png) return null
  return {
    id: crypto.randomUUID(),
    messageId,
    kind: 'node',
    name: name || type,
    // Copied, because the renderer owns the memory its picture is in.
    preview: new Blob([new Uint8Array(png)], { type: 'image/png' }),
    nodeId,
    nodeType: type,
    originalSize: { x: width, y: height }
  }
}
