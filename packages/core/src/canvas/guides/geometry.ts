import { clamp } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { CanvasGuide } from '@kalka/scene-graph/guides'

import { createSceneGeometry, type ViewportTransform } from '#core/geometry'

/** A view of the page, with its size on screen. */
export interface GuideViewport extends ViewportTransform {
  width: number
  height: number
}

/** A line on screen, from its first point to its second. */
export type GuideScreenSegment = Record<'x1' | 'y1' | 'x2' | 'y2', number>

/** Where a guide is on screen: across the whole view for the page's own, or across its frame. */
export function getGuideScreenSegment(
  graph: SceneGraph,
  owner: SceneNode,
  { axis, position }: Pick<CanvasGuide, 'axis' | 'position'>,
  viewport: GuideViewport
): GuideScreenSegment {
  const across = axis === 'x' ? 'height' : 'width'
  const point = (at: number, along: number) =>
    axis === 'x' ? { x: at, y: along } : { x: along, y: at }
  if (owner.type === 'CANVAS') {
    const pan = axis === 'x' ? viewport.panX : viewport.panY
    const at = position * viewport.zoom + pan
    const [from, to] = [point(at, 0), point(at, viewport[across])]
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y }
  }
  const geometry = createSceneGeometry(graph)
  const from = geometry.toWorld(owner, point(position, 0))
  const to = geometry.toWorld(owner, point(position, owner[across]))
  const { panX, panY, zoom } = viewport
  return {
    x1: from.x * zoom + panX,
    y1: from.y * zoom + panY,
    x2: to.x * zoom + panX,
    y2: to.y * zoom + panY
  }
}

/** How far a point is from the nearest point of a line. */
export function distanceToGuideSegment(
  x: number,
  y: number,
  { x1, y1, x2, y2 }: GuideScreenSegment
): number {
  const [width, height] = [x2 - x1, y2 - y1]
  const square = width * width + height * height
  const nearest = square && clamp(((x - x1) * width + (y - y1) * height) / square, 0, 1)
  return Math.hypot(x - (x1 + nearest * width), y - (y1 + nearest * height))
}
