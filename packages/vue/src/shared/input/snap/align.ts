import type { Rect } from '@kalka/scene-graph/primitives'
import type { SnapGuide } from '@kalka/scene-graph/snap'

/** A layer others line up with: its box on the canvas. */
export interface SnapTarget extends Rect {
  id: string
}

/** Where an axis lands: how far the bounds go, and the guides that show why. */
export interface AxisSnap {
  delta: number
  guides: SnapGuide[]
}

type Axis = SnapGuide['axis']

/** Where a box starts, and its size, along one axis. */
function along(axis: Axis, box: Rect): [start: number, size: number] {
  return axis === 'x' ? [box.x, box.width] : [box.y, box.height]
}

/** The line nearest to an edge or the middle of the bounds, when one is near enough. */
export function nearestLine(
  axis: Axis,
  bounds: Rect,
  lines: readonly SnapGuide[],
  threshold: number
): AxisSnap | null {
  const [start, size] = along(axis, bounds)
  let nearest: SnapGuide | null = null
  let delta = threshold
  for (const line of lines) {
    if (line.axis !== axis) continue
    for (const anchor of [start, start + size / 2, start + size]) {
      const distance = line.position - anchor
      if (Math.abs(distance) >= Math.abs(delta)) continue
      nearest = line
      delta = distance
    }
  }
  return nearest && { delta, guides: [nearest] }
}

/**
 * Lines the bounds up with the nearest layers: edge to edge, or middle to middle. Every layer at
 * that distance gets its guide. It runs over all of them on each pointer move, so it only creates
 * something for a match.
 */
export function alignToTargets(
  axis: Axis,
  bounds: Rect,
  targets: readonly SnapTarget[],
  movingIds: ReadonlySet<string>,
  threshold: number
): AxisSnap | null {
  const [start, size] = along(axis, bounds)
  const [crossStart, crossSize] = along(axis === 'x' ? 'y' : 'x', bounds)
  const end = start + size
  const middle = start + size / 2
  let best: AxisSnap | null = null

  const offer = (position: number, anchor: number, target: SnapTarget) => {
    const delta = position - anchor
    const distance = Math.abs(delta)
    if (distance >= threshold || (best && distance > Math.abs(best.delta))) return
    if (movingIds.has(target.id)) return
    if (!best || distance < Math.abs(best.delta)) best = { delta, guides: [] }
    const [from, length] = along(axis === 'x' ? 'y' : 'x', target)
    best.guides.push({
      axis,
      position,
      from: Math.min(crossStart, from),
      to: Math.max(crossStart + crossSize, from + length)
    })
  }

  for (const target of targets) {
    const near = axis === 'x' ? target.x : target.y
    const length = axis === 'x' ? target.width : target.height
    const far = near + length
    // Every pair is out of reach when the boxes are further apart than the threshold.
    if (near - end >= threshold || start - far >= threshold) continue
    offer(near, start, target)
    offer(far, start, target)
    offer(near, end, target)
    offer(far, end, target)
    offer(near + length / 2, middle, target)
  }
  return best
}
