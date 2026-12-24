import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import Matrix from '@kalka/scene-graph/matrix'
import type { Rect } from '@kalka/scene-graph/primitives'

import { ISSUE_MARKER } from '#core/constants'
import type { SceneGeometry, ViewportTransform } from '#core/geometry'

import { sharedBox } from './boxes'

/** The page whose layers are marked, as it is on screen now. */
export interface MarkedPage {
  graph: SceneGraph
  pageId: string
  geometry: SceneGeometry
  view: ViewportTransform
}

function boxOnScreen(node: SceneNode, { geometry, view }: MarkedPage): Rect {
  const { width, height } = node
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height }
  ].map((corner) => Matrix.mapPoint(geometry.screenMatrix(node, view), corner))
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)]
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/** A layer and what holds it, outermost first, or null when one is hidden or off the page. */
function shownPath({ graph, pageId }: MarkedPage, node: SceneNode): SceneNode[] | null {
  const path: SceneNode[] = []
  for (let layer: SceneNode | undefined = node; layer?.visible;) {
    path.unshift(layer)
    if (layer.parentId === pageId) return path
    layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
  }
  return null
}

const isBigEnough = ({ width, height }: Rect) => Math.max(width, height) >= ISSUE_MARKER.minTarget

/**
 * The box on screen a layer's marker goes on: what shows of the layer, or of the nearest layer
 * around it that is big enough to point at, so far out markers gather on frames instead of
 * scattering over detail too small to see. Null when nothing of the layer shows, since a marker
 * must not point at empty canvas.
 */
export function markerTarget(node: SceneNode, page: MarkedPage): Rect | null {
  const path = shownPath(page, node)
  if (!path) return null
  let clip: Rect | null = null
  let target: Rect | null = null
  let shown: Rect | null = null
  for (const [depth, layer] of path.entries()) {
    const box = boxOnScreen(layer, page)
    shown = clip ? sharedBox(box, clip) : box
    if (shown && (depth === 0 || isBigEnough(shown))) target = shown
    if (!layer.clipsContent) continue
    // A clipping layer out of sight hides everything in it.
    if (!shown) return null
    clip = shown
  }
  return shown && target
}
