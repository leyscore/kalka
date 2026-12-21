import { clamp } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import type { CanvasGuide } from '@kalka/scene-graph/guides'
import type { Rect } from '@kalka/scene-graph/primitives'

import { spanOf, type Axis, type Span } from '#core/canvas/overlays/measurement'

import type { GuideRedline } from './types'

function distanceTo(position: number, [start, end]: Span): number {
  return Math.max(start - position, position - end, 0)
}

/** The distance from a guide to a box it does not cross, drawn level with the box's middle. */
function redlineTo(
  axis: Axis,
  position: number,
  target: SceneNode,
  bounds: Rect,
  level: Span
): GuideRedline | null {
  const [start, end] = spanOf(bounds, axis)
  const value = distanceTo(position, [start, end])
  if (value === 0) return null
  const [from, to] = position < start ? [position, start] : [end, position]
  const across = axis === 'x' ? 'y' : 'x'
  const middle = bounds[across] + bounds[axis === 'x' ? 'height' : 'width'] / 2
  const cross = clamp(middle, ...level)
  return { segment: { axis, from, to, cross, value }, targetId: target.id }
}

/** The layers shown in a frame, and with `deep` the ones in them, parents first. */
function* shownInside(graph: SceneGraph, parent: SceneNode, deep: boolean): Generator<SceneNode> {
  for (const id of parent.childIds) {
    const child = graph.getNode(id)
    if (!child?.visible) continue
    yield child
    if (deep) yield* shownInside(graph, child, deep)
  }
}

/**
 * The distance shown while a guide is placed: from outside a frame on the page to the frame,
 * inside it to the nearest layer the guide does not cross.
 */
export function computeGuideRedline(
  graph: SceneGraph,
  pageId: string,
  frameId: string,
  axis: CanvasGuide['axis'],
  position: number,
  deep = false
): GuideRedline | null {
  const frame = graph.getNode(frameId)
  if (frame?.parentId !== pageId) return null
  const bounds = getAxisAlignedWorldBounds(frame, graph)
  if (distanceTo(position, spanOf(bounds, axis)) > 0)
    return redlineTo(axis, position, frame, bounds, [-Infinity, Infinity])
  const level = spanOf(bounds, axis === 'x' ? 'y' : 'x')
  let nearest: GuideRedline | null = null
  for (const layer of shownInside(graph, frame, deep)) {
    const box = getAxisAlignedWorldBounds(layer, graph)
    const redline = redlineTo(axis, position, layer, box, level)
    if (redline && !(nearest && nearest.segment.value <= redline.segment.value)) nearest = redline
  }
  return nearest
}
