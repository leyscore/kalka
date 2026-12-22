import type { Editor } from '@kalka/core/editor'
import { collectResizeDescendants, createResizeSnapshot } from '@kalka/scene-graph/resize'

import { liveGeometry, resizeHandleAt } from '#vue/shared/input/geometry'
import type { DragResize } from '#vue/shared/input/types'

/** Picks up the resize handle of a selected layer at a point, with the layer as it is now. */
export function tryStartResize(cx: number, cy: number, editor: Editor): DragResize | null {
  const start = { x: cx, y: cy }
  const geometry = liveGeometry(editor)
  for (const nodeId of editor.state.selectedIds) {
    const node = editor.graph.getNode(nodeId)
    const hit =
      node && !node.locked ? resizeHandleAt(start, node, geometry, editor.state.zoom) : null
    if (!node || !hit) continue
    return {
      type: 'resize',
      nodeId,
      handle: hit.handle,
      start,
      before: createResizeSnapshot(node),
      inside: collectResizeDescendants(editor.graph, nodeId)
    }
  }
  return null
}
