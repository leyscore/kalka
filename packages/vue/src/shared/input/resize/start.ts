import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import { collectResizeDescendants, createResizeSnapshot } from '@kalka/scene-graph/resize'

import {
  liveGeometry,
  resizeEdgeAt,
  resizeHandleAt,
  type ResizeHandle
} from '#vue/shared/input/geometry'
import type { DragResize } from '#vue/shared/input/types'

/**
 * What of the selection resizes at a point: a handle of any selected layer, or an edge of the only
 * one. Between several, the edges leave room to what is in the gaps.
 */
export function selectionResizeAt(
  cx: number,
  cy: number,
  editor: Editor
): (ResizeHandle & { node: SceneNode }) | null {
  const at = { x: cx, y: cy }
  const { selectedIds, zoom } = editor.state
  const geometry = liveGeometry(editor)
  const find = selectedIds.size === 1 ? [resizeHandleAt, resizeEdgeAt] : [resizeHandleAt]
  for (const id of selectedIds) {
    const node = editor.graph.getNode(id)
    if (!node || node.locked) continue
    for (const hitTest of find) {
      const hit = hitTest(at, node, geometry, zoom)
      if (hit) return { ...hit, node }
    }
  }
  return null
}

/** Picks up what resizes a selected layer at a point, with the layer as it is now. */
export function tryStartResize(cx: number, cy: number, editor: Editor): DragResize | null {
  const hit = selectionResizeAt(cx, cy, editor)
  return (
    hit && {
      type: 'resize',
      nodeId: hit.node.id,
      handle: hit.handle,
      start: { x: cx, y: cy },
      before: createResizeSnapshot(hit.node),
      inside: collectResizeDescendants(editor.graph, hit.node.id)
    }
  )
}
