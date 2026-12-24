import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import { computeBounds } from '@kalka/scene-graph/geometry'
import type { Vector } from '@kalka/scene-graph/primitives'
import { collectResizeDescendants, createResizeSnapshot } from '@kalka/scene-graph/resize'

import {
  HANDLE_REACH,
  liveGeometry,
  resizeEdgeAt,
  resizeHandleAt,
  type ResizeHandle
} from '#vue/shared/input/geometry'
import type { DragResize } from '#vue/shared/input/types'

/** Whether a point is on one of the handles drawn on the box around several layers. */
function isOnBoxHandle(at: Vector, nodes: readonly SceneNode[], editor: Editor): boolean {
  const { x, y, width, height } = computeBounds(nodes.map(liveGeometry(editor).bounds))
  const reach = HANDLE_REACH / editor.state.zoom
  const isNear = (value: number, start: number, size: number) =>
    [start, start + size / 2, start + size].findIndex((stop) => Math.abs(value - stop) <= reach)
  const [column, row] = [isNear(at.x, x, width), isNear(at.y, y, height)]
  return column >= 0 && row >= 0 && !(column === 1 && row === 1)
}

/**
 * What of the selection resizes at a point: a handle or an edge of the only layer. Of several, the
 * layer whose handle is under one drawn on the box around them all: anywhere else a press moves
 * them together, however small they show.
 */
export function selectionResizeAt(
  cx: number,
  cy: number,
  editor: Editor
): (ResizeHandle & { node: SceneNode }) | null {
  const at = { x: cx, y: cy }
  const { selectedIds, zoom } = editor.state
  const geometry = liveGeometry(editor)
  const nodes = [...selectedIds].flatMap((id) => editor.graph.getNode(id) ?? [])
  const isOne = nodes.length === 1
  if (!isOne && !isOnBoxHandle(at, nodes, editor)) return null
  for (const node of nodes) {
    if (node.locked) continue
    const hit =
      resizeHandleAt(at, node, geometry, zoom) ??
      (isOne ? resizeEdgeAt(at, node, geometry, zoom) : null)
    if (hit) return { ...hit, node }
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
