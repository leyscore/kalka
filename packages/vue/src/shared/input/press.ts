import type { Rect, Vector } from '@kalka/scene-graph/primitives'

/** How far, in screen pixels, a press travels before it is a drag and not a click. */
export const MOVE_DRAG_START_THRESHOLD_PX = 3
/** Clicks this close in time (ms) and place (screen pixels) make a double or triple click. */
const SERIES_DELAY = 500
const SERIES_REACH = 5

export function startsDrag(
  dx: number,
  dy: number,
  distance = MOVE_DRAG_START_THRESHOLD_PX
): boolean {
  return Math.hypot(dx, dy) >= distance
}

/** The box between the press and the pointer, whichever way the drag goes. */
export function marqueeRect(start: Vector, cx: number, cy: number): Rect {
  return {
    x: Math.min(start.x, cx),
    y: Math.min(start.y, cy),
    width: Math.abs(cx - start.x),
    height: Math.abs(cy - start.y)
  }
}

/** Counts the clicks that follow each other in one place. */
export function createClickSeries() {
  let last = { at: -Infinity, sx: 0, sy: 0 }
  let count = 0
  return {
    /** Counts a click and says which one of its series it is, from 1. */
    add(sx: number, sy: number): number {
      const at = performance.now()
      const follows =
        at - last.at < SERIES_DELAY &&
        Math.abs(sx - last.sx) < SERIES_REACH &&
        Math.abs(sy - last.sy) < SERIES_REACH
      count = follows ? count + 1 : 1
      last = { at, sx, sy }
      return count
    },
    count: () => count
  }
}
