import type { Editor } from '@kalka/core/editor'
import {
  getAxisAlignedBoundsThrough,
  getNodeLocalMatrix,
  getParentWorldMatrix
} from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { resolveObjectPixelSnap, worldDeltaToParentLocal } from '#vue/shared/input/snap'
import { surroundingsOf } from '#vue/shared/input/snap/surroundings'
import type { DragMove } from '#vue/shared/input/types'

/** The box on the canvas around the dragged layers, `delta` away from where they were pressed. */
function movedBounds(drag: DragMove, delta: Vector, editor: Editor): Rect | null {
  const { graph } = editor
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const [id, pressed] of drag.originals) {
    const node = graph.getNode(id)
    if (!node) continue
    const parent = getParentWorldMatrix(graph.getNode(node.parentId ?? ''), graph)
    const toCanvas = Matrix.multiply(parent, getNodeLocalMatrix(node, pressed))
    const { x, y, width, height } = getAxisAlignedBoundsThrough(toCanvas, node)
    box.left = Math.min(box.left, x + delta.x)
    box.top = Math.min(box.top, y + delta.y)
    box.right = Math.max(box.right, x + delta.x + width)
    box.bottom = Math.max(box.bottom, y + delta.y + height)
  }
  if (box.left > box.right) return null
  return { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top }
}

function dragParentId(drag: DragMove, editor: Editor): string {
  const [first] = drag.originals.keys()
  return editor.graph.getNode(first)?.parentId ?? editor.state.currentPageId
}

/**
 * Where a move of `dx`, `dy` on the canvas takes the dragged layers, along the axes of the layer
 * that holds them: the move itself, plus what lands them on a layer, a guide or the pixel grid.
 */
export function applyMoveSnap(
  drag: DragMove,
  dx: number,
  dy: number,
  editor: Editor,
  disableSnapping = false
): { dx: number; dy: number } {
  const parentId = dragParentId(drag, editor)
  const delta = worldDeltaToParentLocal({ x: dx, y: dy }, parentId, editor)
  const bounds = disableSnapping ? null : movedBounds(drag, { x: dx, y: dy }, editor)
  if (!bounds) {
    editor.setSnapGuides([])
    return { dx: delta.x, dy: delta.y }
  }

  // An instance moved for a layer inside it is dragged without being selected.
  const moving = new Set([...editor.state.selectedIds, ...drag.originals.keys()])
  const { layers, lines } = surroundingsOf(drag, parentId, editor, moving)
  const snap = resolveObjectPixelSnap(moving, bounds, layers, editor, lines)
  editor.setSnapGuides(snap.guides)
  const landing = worldDeltaToParentLocal(snap.correction, parentId, editor)
  return { dx: delta.x + landing.x, dy: delta.y + landing.y }
}
