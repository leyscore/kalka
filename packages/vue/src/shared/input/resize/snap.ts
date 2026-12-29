import type { Editor } from '@kalka/core/editor'
import { drawnLayers, type SceneNode } from '@kalka/scene-graph'
import {
  getAxisAlignedBoundsThrough,
  getAxisAlignedWorldBounds,
  getWorldMatrix
} from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { movedEdges, moveEdge } from '#vue/shared/input/resize/rect'
import {
  optionalEditorState,
  resolveObjectPixelSnap,
  worldDeltaToParentLocal
} from '#vue/shared/input/snap'
import { surroundingsOf } from '#vue/shared/input/snap/surroundings'
import type { DragResize, HandlePosition } from '#vue/shared/input/types'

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

/** How far the moving part of a layer goes on the canvas to land, showing the guides it lands on. */
function landMovingPart(drag: object, node: SceneNode, part: Rect, editor: Editor): Vector {
  const moving = new Set([node.id])
  const parentId = node.parentId ?? editor.state.currentPageId
  const { layers, lines } = surroundingsOf(drag, parentId, editor, moving)
  const snap = resolveObjectPixelSnap(moving, part, layers, editor, lines)
  editor.state.snapGuides = snap.guides
  return snap.correction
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
  const correction = landMovingPart(drag, node, movingPart(edges, bounds), editor)
  const landing = worldDeltaToParentLocal(correction, node.parentId ?? state.currentPageId, editor)
  const [x, width] = moveEdge([rect.x, rect.width], edges.x, landing.x)
  const [y, height] = moveEdge([rect.y, rect.height], edges.y, landing.y)
  return { x, y, width: Math.max(1, width), height: Math.max(1, height) }
}

/** A movement on the canvas, measured along a layer's own axes. */
function alongOwnAxes(delta: Vector, node: SceneNode, editor: Editor): Vector {
  const toOwn = Matrix.invert(getWorldMatrix(node, editor.graph))
  return toOwn ? Matrix.mapVector(toOwn, delta) : delta
}

/**
 * How far a pointer that went `moved` on the canvas drags the edges it holds, along the layer's
 * own axes. They land on what is near, as in {@link snapMovingEdges}, but from where the pointer
 * has them: past the center of a layer resized around it, that is the other side of the box.
 */
export function dragOwnEdges(
  d: DragResize,
  node: SceneNode,
  moved: Vector,
  editor: Editor,
  disableSnapping: boolean
): Vector {
  const dragged = alongOwnAxes(moved, node, editor)
  const state = optionalEditorState(editor)
  if (!state) return dragged
  if (disableSnapping || !standsStraight(node, editor)) {
    state.snapGuides = []
    return dragged
  }

  const { x, y, width, height } = d.before
  const edges = movedEdges(d.handle)
  // The end of a line is a corner too, and must not give it a height by landing beside it.
  if (width < 1 && Math.abs(dragged.x) < 0.5) edges.x = null
  if (height < 1 && Math.abs(dragged.y) < 0.5) edges.y = null
  const { x: left, y: top, ...size } = movingPart(edges, { x: 0, y: 0, width, height })
  const pressed = getWorldMatrix({ ...node, x, y, width, height }, drawnLayers(editor.graph))
  const corner = Matrix.translated(
    left + (edges.x ? dragged.x : 0),
    top + (edges.y ? dragged.y : 0)
  )
  const part = getAxisAlignedBoundsThrough(Matrix.multiply(pressed, corner), size)
  const landing = alongOwnAxes(landMovingPart(d, node, part, editor), node, editor)
  return {
    x: dragged.x + (edges.x ? landing.x : 0),
    y: dragged.y + (edges.y ? landing.y : 0)
  }
}
