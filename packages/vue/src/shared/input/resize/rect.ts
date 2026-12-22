import type { Rect } from '@kalka/scene-graph/primitives'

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
  origRect: Rect,
  width: number,
  height: number,
  dx: number,
  dy: number
): Rect {
  const edges = movedEdges(handle)
  const aspect = origRect.width / origRect.height
  const isCorner = edges.x !== null && edges.y !== null
  const widthLeads = isCorner ? Math.abs(dx) > Math.abs(dy) : edges.x !== null
  const size = { width, height }
  // A corner pulled past the opposite one keeps its sign, which flips the box afterwards.
  if (widthLeads) size.height = (Math.abs(width) / aspect) * (isCorner ? Math.sign(height || 1) : 1)
  else size.width = Math.abs(height) * aspect * (isCorner ? Math.sign(width || 1) : 1)
  return {
    x: resizeSpan([origRect.x, origRect.width], edges.x, size.width),
    y: resizeSpan([origRect.y, origRect.height], edges.y, size.height),
    ...size
  }
}

/** Turns a span pulled past its other edge the right way round; no side goes below a pixel. */
function settle([start, size]: Span): Span {
  return [size < 0 ? start + size : start, Math.max(1, Math.abs(size))]
}

export function calculateResizeRect(
  handle: HandlePosition,
  origRect: Rect,
  dx: number,
  dy: number,
  constrain: boolean
): Rect {
  const edges = movedEdges(handle)
  const [left, wide] = moveEdge([origRect.x, origRect.width], edges.x, dx)
  const [top, tall] = moveEdge([origRect.y, origRect.height], edges.y, dy)
  const keepsRatio = constrain && origRect.width > 0 && origRect.height > 0
  const rect = keepsRatio
    ? constrainToAspectRatio(handle, origRect, wide, tall, dx, dy)
    : { x: left, y: top, width: wide, height: tall }
  const [x, width] = settle([rect.x, rect.width])
  const [y, height] = settle([rect.y, rect.height])
  return { x, y, width, height }
}
