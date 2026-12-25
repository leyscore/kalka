import type { Vector } from '@kalka/scene-graph/primitives'

import type { PlacedArrow } from './place'

/** Screen pixels from an arrow's line that still take it. */
const REACH = 6
/** Screen pixels at both ends of an arrow that stay with the edge of the screen there. */
const END = 10

/** Whether a point is on a horizontal or vertical line. */
function isOnSegment(from: Vector, to: Vector, { x, y }: Vector): boolean {
  return (
    x >= Math.min(from.x, to.x) - REACH &&
    x <= Math.max(from.x, to.x) + REACH &&
    y >= Math.min(from.y, to.y) - REACH &&
    y <= Math.max(from.y, to.y) + REACH
  )
}

const isNear = (a: Vector | undefined, b: Vector) =>
  a !== undefined && Math.hypot(a.x - b.x, a.y - b.y) < END

/** The arrow whose label is at a point of the screen, the one drawn last first. */
export function arrowLabelAt(placed: readonly PlacedArrow[], { x, y }: Vector) {
  return placed.findLast(({ label }) => {
    if (!label) return false
    const { box } = label
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  })
}

/** The arrow whose line is at a point of the screen, the one drawn last first. */
export function arrowLineAt(placed: readonly PlacedArrow[], point: Vector) {
  return placed.findLast(({ points }) => {
    if (isNear(points.at(0), point) || isNear(points.at(-1), point)) return false
    return points.some((to, index) => {
      const from = points.at(index - 1)
      return index > 0 && from !== undefined && isOnSegment(from, to, point)
    })
  })
}
