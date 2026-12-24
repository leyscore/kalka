import type { Editor } from '@kalka/core/editor'
import { drawnLayers, type SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import type { Rect } from '@kalka/scene-graph/primitives'

import { movedEdges, moveEdge } from '#vue/shared/input/resize/rect'
import {
  optionalEditorState,
  resolveObjectPixelSnap,
  worldDeltaToParentLocal
} from '#vue/shared/input/snap'
import { surroundingsOf } from '#vue/shared/input/snap/surroundings'
import type { HandlePosition } from '#vue/shared/input/types'

/** Whether the layer's sides run along the canvas's axes, turned by nothing it is in either. */
function standsStraight(node: SceneNode, editor: Editor): boolean {
  const matrix = getWorldMatrix(node, editor.graph)
  return Math.abs(matrix[1]) <= 1e-6 && Math.abs(matrix[3]) <= 1e-6
}

/** The part of a box a handle moves: an edge, or the point where two of them meet. */
function movingPart(edges: ReturnType<typeof movedEdges>, box: Rect): Rect {
  return {
    x: edges.x === 'far' ? box.x + box.width : box.x,
    y: edges.y === 'far' ? box.y + box.height : box.y,
    width: edges.x ? 0 : box.width,
    height: edges.y ? 0 : box.height
  }
}

/**
 * Lands the edges of `nodeId` that `handle` moves on nearby layers, guides and the pixel grid,
 * showing the guides it snapped to; `rect` is in its parent's axes. Resizing and drawing share
 * it, and `drag` is the gesture it is part of.
 */
export function snapMovingEdges(
  drag: object,
  nodeId: string,
  handle: HandlePosition,
  rect: Rect,
  editor: Editor,
  disableSnapping: boolean
): Rect {
  const state = optionalEditorState(editor)
  const node = editor.graph.getNode(nodeId)
  if (!state || !node) return rect
  // What is snapped to is straight: a correction for it would not fit a turned layer's sides.
  if (disableSnapping || !standsStraight(node, editor)) {
    state.snapGuides = []
    return rect
  }

  const edges = movedEdges(handle)
  const bounds = getAxisAlignedWorldBounds({ ...node, ...rect }, drawnLayers(editor.graph))
  const moving = new Set([nodeId])
  const parentId = node.parentId ?? state.currentPageId
  const { layers, lines } = surroundingsOf(drag, parentId, editor, moving)
  const snap = resolveObjectPixelSnap(moving, movingPart(edges, bounds), layers, editor, lines)
  state.snapGuides = snap.guides

  const landing = worldDeltaToParentLocal(snap.correction, parentId, editor)
  const [x, width] = moveEdge([rect.x, rect.width], edges.x, landing.x)
  const [y, height] = moveEdge([rect.y, rect.height], edges.y, landing.y)
  return { x, y, width: Math.max(1, width), height: Math.max(1, height) }
}
