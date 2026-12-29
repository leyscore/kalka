import type { SceneNode } from '@kalka/scene-graph'
import { getNodeLocalMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import type { HandlePosition } from '#vue/shared/input/types'

/** The edge a handle moves along an axis: the near one (left or top), the far one, or none. */
type MovedEdge = 'near' | 'far' | null

export function movedEdges(handle: HandlePosition): Record<'x' | 'y', MovedEdge> {
  const edge = (near: string, far: string): MovedEdge => {
    if (handle.includes(near)) return 'near'
    return handle.includes(far) ? 'far' : null
  }
  return { x: edge('w', 'e'), y: edge('n', 's') }
}

/** A box's start and size along one axis. */
type Span = [start: number, size: number]

/** The span once the edge a handle moves has gone `delta`; its size can go below zero. */
export function moveEdge([start, size]: Span, edge: MovedEdge, delta: number): Span {
  if (edge === 'near') return [start + delta, size - delta]
  return [start, edge === 'far' ? size + delta : size]
}

/** The span at its new size, held by the edge the handle leaves in place, or by its middle. */
function resizeSpan([start, size]: Span, edge: MovedEdge, next: number): number {
  if (edge === 'near') return start + size - Math.abs(next)
  return edge === 'far' ? start : start + (size - next) / 2
}

/**
 * The resized box with the proportions it had: a side handle grows the other side about its
 * middle, and a corner follows the axis the pointer went furthest along.
 */
export function constrainToAspectRatio(
  handle: HandlePosition,
  from: Rect,
  { width, height }: Pick<Rect, 'width' | 'height'>,
  dragged: Vector
): Rect {
  const edges = movedEdges(handle)
  const aspect = from.width / from.height
  const isCorner = edges.x !== null && edges.y !== null
  const widthLeads = isCorner ? Math.abs(dragged.x) > Math.abs(dragged.y) : edges.x !== null
  const size = { width, height }
  // A corner pulled past the opposite one keeps its sign, which flips the box afterwards.
  if (widthLeads) size.height = (Math.abs(width) / aspect) * (isCorner ? Math.sign(height || 1) : 1)
  else size.width = Math.abs(height) * aspect * (isCorner ? Math.sign(width || 1) : 1)
  return {
    x: resizeSpan([from.x, from.width], edges.x, size.width),
    y: resizeSpan([from.y, from.height], edges.y, size.height),
    ...size
  }
}

/** Turns a span pulled past its other edge the right way round; no side goes below a pixel. */
function settle([start, size]: Span): Span {
  return [size < 0 ? start + size : start, Math.max(1, Math.abs(size))]
}

/** The box once a handle of it was dragged, which `constrain` (Shift) keeps in proportion. */
export function calculateResizeRect(
  handle: HandlePosition,
  from: Rect,
  dragged: Vector,
  constrain: boolean
): Rect {
  const edges = movedEdges(handle)
  const [left, wide] = moveEdge([from.x, from.width], edges.x, dragged.x)
  const [top, tall] = moveEdge([from.y, from.height], edges.y, dragged.y)
  const keepsRatio = constrain && from.width > 0 && from.height > 0
  const rect = keepsRatio
    ? constrainToAspectRatio(handle, from, { width: wide, height: tall }, dragged)
    : { x: left, y: top, width: wide, height: tall }
  const [x, width] = settle([rect.x, rect.width])
  const [y, height] = settle([rect.y, rect.height])
  return { x, y, width, height }
}

/** A side at least a pixel long. One that was thinner, such as a line's, keeps what it had. */
function atLeastAPixel(size: number, from: number): number {
  return Math.abs(size) < 1 ? Math.min(1, from) : Math.abs(size)
}

/** The size of a box when every edge a handle moves takes the opposite one along. */
function sizeAroundCenter(
  handle: HandlePosition,
  from: Rect,
  dragged: Vector,
  constrain: boolean
): Size {
  const edges = movedEdges(handle)
  const [, width] = moveEdge([0, from.width], edges.x, dragged.x * 2)
  const [, height] = moveEdge([0, from.height], edges.y, dragged.y * 2)
  if (!constrain || from.width <= 0 || from.height <= 0) {
    return { width: atLeastAPixel(width, from.width), height: atLeastAPixel(height, from.height) }
  }
  const scaled = constrainToAspectRatio(handle, from, { width, height }, dragged)
  const size = { width: Math.abs(scaled.width), height: Math.abs(scaled.height) }
  // The shorter side stops at a pixel, and the longer one with it, to keep the proportions.
  const smallest = Math.min(1, 1 / Math.min(from.width, from.height))
  return size.width < from.width * smallest
    ? { width: from.width * smallest, height: from.height * smallest }
    : size
}

/** How far the middle of a layer is from its `x` and `y`, in its parent's axes. */
function middleOf(node: SceneNode, size: Size): Vector {
  const middle = { x: size.width / 2, y: size.height / 2 }
  // Only a line turns about its start; any other layer has its middle where its box has it.
  if (node.type !== 'LINE' || !node.rotation) return middle
  return Matrix.mapPoint(getNodeLocalMatrix({ ...node, ...size }, { x: 0, y: 0 }), middle)
}

/**
 * The box of `node` once a handle was dragged with its center held in place. `from` is its box at
 * the press, and `dragged` is along the layer's own axes, which may be turned.
 */
export function resizeAroundCenter(
  node: SceneNode,
  handle: HandlePosition,
  from: Rect,
  dragged: Vector,
  constrain: boolean
): Rect {
  const size = sizeAroundCenter(handle, from, dragged, constrain)
  const before = middleOf(node, { width: from.width, height: from.height })
  const after = middleOf(node, size)
  return { x: from.x + (before.x - after.x), y: from.y + (before.y - after.y), ...size }
}
