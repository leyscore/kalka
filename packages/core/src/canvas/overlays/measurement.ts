import type { Rect } from '@kalka/scene-graph/primitives'

export type Axis = 'x' | 'y'

/** Where something starts and ends along an axis. */
export type Span = [start: number, end: number]

/** A measured distance: a line along `axis`, drawn at `cross` on the other one. */
export interface MeasurementSegment extends Record<'from' | 'to' | 'cross', number> {
  axis: Axis
  value: number
}

export function spanOf(box: Rect, axis: Axis): Span {
  const start = box[axis]
  return [start, start + (axis === 'x' ? box.width : box.height)]
}

function contains([start, end]: Span, inner: Span): boolean {
  return start <= inner[0] && inner[1] <= end
}

function segment(axis: Axis, [from, to]: Span, cross: number): MeasurementSegment {
  return { axis, from, to, cross, value: to - from }
}

/** The empty space between two spans, or null when they meet. */
function gapBetween(a: Span, b: Span): Span | null {
  if (a[1] <= b[0]) return [a[1], b[0]]
  return b[1] <= a[0] ? [b[1], a[0]] : null
}

/**
 * Where to draw the distance along the other axis: the middle of what two spans share. When they
 * share nothing, the two distances of a corner join into an L: the horizontal one leaves at the
 * edge of `from` and the vertical one arrives at the edge of `to`.
 */
function crossing(axis: Axis, from: Span, to: Span): number {
  if (from[1] < to[0]) return axis === 'x' ? to[0] : from[1]
  if (to[1] < from[0]) return axis === 'x' ? to[1] : from[0]
  return (Math.max(from[0], to[0]) + Math.min(from[1], to[1])) / 2
}

/** The distances Figma shows between two boxes: around the inner one, or between separate ones. */
export function computeMeasurementSegments(from: Rect, to: Rect): MeasurementSegment[] {
  const spans = (box: Rect) => ({ x: spanOf(box, 'x'), y: spanOf(box, 'y') })
  const [a, b] = [spans(from), spans(to)]
  const inside = contains(b.x, a.x) && contains(b.y, a.y)
  if (!inside && contains(a.x, b.x) && contains(a.y, b.y))
    return computeMeasurementSegments(to, from)

  const axes = [
    { axis: 'x', other: 'y', middle: from.y + from.height / 2 },
    { axis: 'y', other: 'x', middle: from.x + from.width / 2 }
  ] as const
  const segments = axes.flatMap(({ axis, other, middle }) => {
    if (inside) {
      const [inner, outer] = [a[axis], b[axis]]
      return [
        segment(axis, [outer[0], inner[0]], middle),
        segment(axis, [inner[1], outer[1]], middle)
      ]
    }
    const gap = gapBetween(a[axis], b[axis])
    return gap ? [segment(axis, gap, crossing(other, a[other], b[other]))] : []
  })
  return segments.filter(({ value, cross }) => value > 0 && (inside || Number.isFinite(cross)))
}
