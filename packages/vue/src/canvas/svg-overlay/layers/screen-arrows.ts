import type { Color, Vector } from '@kalka/scene-graph/primitives'

import {
  ARROW_LABEL,
  placeDraggedArrow,
  placeScreenArrows,
  type PlacedArrow
} from '#vue/canvas/screen-arrows/place'
import { box, screenRect } from '#vue/canvas/svg-overlay/draw'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { css, WHITE, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

/** Neither the blue of the selection and of prototypes nor the purple of components. */
const ARROW: Color = { r: 0.761, g: 0.341, b: 0.047, a: 1 }
const STROKE = css(ARROW)
const LINE_WIDTH = 1.5
const PICKED_LINE_WIDTH = 3
/** Radius of the corners where an arrow turns. */
const TURN = 8
const HEAD = { length: 8, half: 4.5 }
const DOT_RADIUS = 3

function towards(from: Vector, to: Vector, distance: number): Vector {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return {
    x: from.x + ((to.x - from.x) / length) * distance,
    y: from.y + ((to.y - from.y) / length) * distance
  }
}

/** The line through points with its corners rounded, as far as the segments leave room to. */
function roundedPath(points: readonly Vector[]): string {
  const parts: string[] = []
  for (const [index, point] of points.entries()) {
    const before = index > 0 ? points.at(index - 1) : undefined
    const after = points.at(index + 1)
    if (!before || !after) {
      parts.push(`${before ? 'L' : 'M'} ${point.x} ${point.y}`)
      continue
    }
    const room = Math.min(
      Math.hypot(point.x - before.x, point.y - before.y),
      Math.hypot(after.x - point.x, after.y - point.y)
    )
    const radius = Math.min(TURN, room / 2)
    const start = towards(point, before, radius)
    const end = towards(point, after, radius)
    parts.push(`L ${start.x} ${start.y} Q ${point.x} ${point.y} ${end.x} ${end.y}`)
  }
  return parts.join(' ')
}

function line(points: readonly Vector[], strokeWidth: number): OverlayShape[] {
  const tip = points.at(-1)
  const [start] = points
  // The arrowhead points along the last part that has a length.
  const before = points.findLast((point) => tip && Math.hypot(point.x - tip.x, point.y - tip.y) > 1)
  if (!tip || !before) return []
  const back = towards(tip, before, HEAD.length)
  const side = { x: (tip.y - back.y) / HEAD.length, y: (back.x - tip.x) / HEAD.length }
  const corner = (reach: number) => [back.x + side.x * reach, back.y + side.y * reach]
  return [
    { type: 'path', d: roundedPath([...points.slice(0, -1), back]), stroke: STROKE, strokeWidth },
    {
      type: 'polygon',
      points: [tip.x, tip.y, ...corner(HEAD.half), ...corner(-HEAD.half)],
      fill: STROKE
    },
    { type: 'ellipse', cx: start.x, cy: start.y, rx: DOT_RADIUS, ry: DOT_RADIUS, fill: STROKE }
  ]
}

function label({ label: placed }: PlacedArrow, isPicked: boolean): OverlayShape[] {
  if (!placed) return []
  const { text, box: pill } = placed
  const { fontSize, fontWeight, padding, height } = ARROW_LABEL
  const shape = { rx: height / 2, fill: STROKE }
  return [
    box(pill, isPicked ? { ...shape, stroke: WHITE, strokeWidth: 2 } : shape),
    {
      type: 'text',
      x: pill.x + padding,
      y: pill.y + height / 2 + fontSize * 0.36,
      text,
      fill: WHITE,
      fontSize,
      fontWeight
    }
  ]
}

/**
 * The arrows between the screens of the page, with their labels over every line, and the one being
 * dragged with the screen it would reach. They are only drawn here, over the canvas, so no export
 * ever has them.
 */
export function screenArrowsLayer(context: OverlayContext, pageId: string): OverlayShape[] {
  const { screenArrowDrag: drag, pickedScreenArrow: picked, showScreenArrows } = context.overlays
  if (showScreenArrows === false) return []
  const placed = placeScreenArrows(context, pageId)
  const shapes = placed.flatMap(({ arrow, points }) =>
    line(points, arrow.id === picked ? PICKED_LINE_WIDTH : LINE_WIDTH)
  )
  for (const arrow of placed) shapes.push(...label(arrow, arrow.arrow.id === picked))
  const dragged = drag && placeDraggedArrow(context, pageId, drag)
  if (dragged) {
    const { target, points } = dragged
    if (target)
      shapes.push(box(screenRect(context.view, target), { stroke: STROKE, strokeWidth: 2 }))
    shapes.push(...line(points, LINE_WIDTH))
  }
  return shapes
}
