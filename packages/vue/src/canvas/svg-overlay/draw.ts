import type { RenderOverlays } from '@kalka/core/canvas'
import { createSceneGeometry, type ViewportTransform } from '@kalka/core/geometry'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import type { OverlayShape, Paint } from '#vue/canvas/svg-overlay/shapes'

/** What placing layers on screen takes. */
export interface Placing {
  graph: SceneGraph
  view: ViewportTransform
  overlays: Pick<RenderOverlays, 'rotationPreview'>
  /** Page children seen from another view than the rest, with all they hold. */
  held?: { ids: ReadonlySet<string>; view: ViewportTransform }
}

/** The view a layer is drawn from: a drag of the page leaves its locked layers where they are. */
export function viewOf({ graph, view, held }: Placing, node: SceneNode): ViewportTransform {
  if (!held || held.ids.size === 0) return view
  return graph.closest(node.id, ({ id }) => held.ids.has(id)) ? held.view : view
}

/** A line runs along one axis and stands at a position on the other. */
export type Axis = 'x' | 'y'

/** A point of the canvas in screen pixels. */
export function screenPoint({ panX, panY, zoom }: ViewportTransform, { x, y }: Vector): Vector {
  return { x: x * zoom + panX, y: y * zoom + panY }
}

/** A box of the canvas in screen pixels. */
export function screenRect(view: ViewportTransform, rect: Rect): Rect {
  const { x, y } = screenPoint(view, rect)
  return { x, y, width: rect.width * view.zoom, height: rect.height * view.zoom }
}

/** The point at fractions of a box's width and height; its middle by default. */
export function pointIn({ x, y, width, height }: Rect, across = 0.5, down = 0.5): Vector {
  return { x: x + width * across, y: y + height * down }
}

export function box({ x, y, width, height }: Rect, paint: Paint & { rx?: number }): OverlayShape {
  return { type: 'rect', x, y, width, height, ...paint }
}

export function line(from: Vector, to: Vector, paint: Paint): OverlayShape {
  return { type: 'line', x1: from.x, y1: from.y, x2: to.x, y2: to.y, ...paint }
}

/** A straight line at `at` on `axis`, so an `x` line stands upright, over a span of the other. */
export function lineAt(
  axis: Axis,
  at: number,
  [from, to]: readonly [number, number],
  paint: Paint
): OverlayShape {
  return axis === 'x'
    ? line({ x: at, y: from }, { x: at, y: to }, paint)
    : line({ x: from, y: at }, { x: to, y: at }, paint)
}

export function dot({ x, y }: Vector, radius: number, paint: Paint): OverlayShape {
  return { type: 'ellipse', cx: x, cy: y, rx: radius, ry: radius, ...paint }
}

/** A layer's own box, in its own coordinates. */
export function nodeBox({ width, height }: SceneNode, paint: Paint & { rx?: number }) {
  return box({ x: 0, y: 0, width, height }, paint)
}

/** What `draw` makes of each layer in the layer's own coordinates, placed where it is on screen. */
export function onNodes(
  placing: Placing,
  nodes: Iterable<SceneNode>,
  draw: (node: SceneNode) => OverlayShape[]
): OverlayShape[] {
  const geometry = createSceneGeometry(placing.graph, placing.overlays.rotationPreview)
  return Array.from(nodes, (node) => ({
    type: 'group',
    matrix: geometry.screenMatrix(node, viewOf(placing, node)),
    children: draw(node)
  }))
}

/** The layers with these ids; an absent id or a layer that is gone is left out. */
export function nodesOf(graph: SceneGraph, ids: Iterable<string | null | undefined>): SceneNode[] {
  return Array.from(ids).flatMap((id) => (id ? (graph.getNode(id) ?? []) : []))
}
