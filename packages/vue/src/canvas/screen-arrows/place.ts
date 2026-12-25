import { drawnLayers, linkableScreens, screenArrows, type ScreenArrow } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { pointIn, screenPoint, type Placing } from '#vue/canvas/svg-overlay/draw'
import { ellipsize } from '#vue/canvas/svg-overlay/layers/labels'
import type { MeasureText } from '#vue/canvas/svg-overlay/shapes'

import { arrowRoute, type ArrowRoute } from './route'

/** An arrow's label, in screen pixels: its size never changes, so a whole site map can be read. */
export const ARROW_LABEL = { fontSize: 11, fontWeight: 500, height: 20, padding: 7, maxText: 160 }

/** An arrow between two screens where it is drawn, in screen pixels. */
export interface PlacedArrow {
  arrow: ScreenArrow
  points: Vector[]
  /** The middle of its label, which it has a place for even without one. */
  labelAt: Vector
  label: { text: string; box: Rect } | null
}

export interface ArrowPlacing extends Pick<Placing, 'graph' | 'view'> {
  measureText: MeasureText
}

/** The boxes on the canvas of the screens that arrows can link, by id. */
function screenBoxes({ graph }: ArrowPlacing, pageId: string): Map<string, Rect> {
  const layers = drawnLayers(graph)
  return new Map(
    [...linkableScreens(graph, pageId)]
      .filter(([, screen]) => screen.visible)
      .map(([id, screen]) => [id, getAxisAlignedWorldBounds(screen, layers)])
  )
}

function placeRoute({ view }: ArrowPlacing, { points, labelled }: ArrowRoute) {
  const placed = points.map((point) => screenPoint(view, point))
  const [from, to] = placed.slice(labelled)
  return {
    points: placed,
    labelAt: pointIn({ x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y })
  }
}

function placeLabel(measure: MeasureText, label: string | undefined, { x, y }: Vector) {
  if (!label) return null
  const { fontSize, fontWeight, height, padding, maxText } = ARROW_LABEL
  const text = ellipsize(measure, label, fontSize, fontWeight, maxText)
  const width = measure(text, fontSize, fontWeight) + padding * 2
  return { text, box: { x: x - width / 2, y: y - height / 2, width, height } }
}

/** The arrows of a page where they are drawn. */
export function placeScreenArrows(context: ArrowPlacing, pageId: string): PlacedArrow[] {
  const arrows = screenArrows(context.graph, pageId)
  if (arrows.length === 0) return []
  const boxes = screenBoxes(context, pageId)
  const obstacles = [...boxes.values()]
  return arrows.flatMap((arrow) => {
    const from = boxes.get(arrow.from)
    const to = boxes.get(arrow.to)
    if (!from || !to) return []
    // Two screens that lead to each other have an arrow each way, side by side.
    const isBothWays = arrows.some((other) => other.from === arrow.to && other.to === arrow.from)
    const lane = arrow.from < arrow.to ? 1 / 3 : 2 / 3
    const route = arrowRoute(from, to, obstacles, isBothWays ? lane : undefined)
    const placed = placeRoute(context, route)
    return { arrow, ...placed, label: placeLabel(context.measureText, arrow.label, placed.labelAt) }
  })
}

/** An arrow being dragged out of a screen: to another one, or to a point of the canvas. */
export function placeDraggedArrow(
  context: ArrowPlacing,
  pageId: string,
  { sourceId, targetId, x, y }: { sourceId: string; targetId: string | null } & Vector
): { points: Vector[]; target: Rect | null } | null {
  const boxes = screenBoxes(context, pageId)
  const from = boxes.get(sourceId)
  if (!from) return null
  const target = (targetId && boxes.get(targetId)) || null
  const to = target ?? { x, y, width: 0, height: 0 }
  const route = arrowRoute(from, to, target ? [...boxes.values()] : [])
  return { points: placeRoute(context, route).points, target }
}
