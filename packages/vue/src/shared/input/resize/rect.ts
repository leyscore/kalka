import type { Rect, Vector } from '@kalka/scene-graph/primitives'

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
