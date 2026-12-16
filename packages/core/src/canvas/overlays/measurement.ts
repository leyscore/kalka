import type { Rect } from '@kalka/scene-graph/primitives'

export interface MeasurementSegment {
  axis: 'x' | 'y'
  from: number
  to: number
  cross: number
  value: number
}

function center(start: number, size: number) {
  return start + size / 2
}

function overlapCenter(startA: number, endA: number, startB: number, endB: number) {
  return (Math.max(startA, startB) + Math.min(endA, endB)) / 2
}

function horizontalCross(from: Rect, to: Rect) {
  const fromBottom = from.y + from.height
  const toBottom = to.y + to.height
  if (fromBottom < to.y) return fromBottom
  if (toBottom < from.y) return from.y
  return overlapCenter(from.y, fromBottom, to.y, toBottom)
}

function verticalCross(from: Rect, to: Rect) {
  const fromRight = from.x + from.width
  const toRight = to.x + to.width
  if (fromRight < to.x) return to.x
  if (toRight < from.x) return toRight
  return overlapCenter(from.x, fromRight, to.x, toRight)
}

export function computeMeasurementSegments(from: Rect, to: Rect): MeasurementSegment[] {
  const segments: MeasurementSegment[] = []
  const fromRight = from.x + from.width
  const toRight = to.x + to.width
  const fromBottom = from.y + from.height
  const toBottom = to.y + to.height

  const fromInsideTo =
    from.x >= to.x && fromRight <= toRight && from.y >= to.y && fromBottom <= toBottom
  const toInsideFrom =
    to.x >= from.x && toRight <= fromRight && to.y >= from.y && toBottom <= fromBottom

  if (fromInsideTo) {
    segments.push(
      {
        axis: 'x',
        from: to.x,
        to: from.x,
        cross: center(from.y, from.height),
        value: from.x - to.x
      },
      {
        axis: 'x',
        from: fromRight,
        to: toRight,
        cross: center(from.y, from.height),
        value: toRight - fromRight
      },
      {
        axis: 'y',
        from: to.y,
        to: from.y,
        cross: center(from.x, from.width),
        value: from.y - to.y
      },
      {
        axis: 'y',
        from: fromBottom,
        to: toBottom,
        cross: center(from.x, from.width),
        value: toBottom - fromBottom
      }
    )
    return segments.filter((segment) => segment.value > 0)
  }

  if (toInsideFrom) {
    return computeMeasurementSegments(to, from)
  }

  if (fromRight <= to.x) {
    segments.push({
      axis: 'x',
      from: fromRight,
      to: to.x,
      cross: horizontalCross(from, to),
      value: to.x - fromRight
    })
  } else if (toRight <= from.x) {
    segments.push({
      axis: 'x',
      from: toRight,
      to: from.x,
      cross: horizontalCross(from, to),
      value: from.x - toRight
    })
  }

  if (fromBottom <= to.y) {
    segments.push({
      axis: 'y',
      from: fromBottom,
      to: to.y,
      cross: verticalCross(from, to),
      value: to.y - fromBottom
    })
  } else if (toBottom <= from.y) {
    segments.push({
      axis: 'y',
      from: toBottom,
      to: from.y,
      cross: verticalCross(from, to),
      value: from.y - toBottom
    })
  }

  return segments.filter((segment) => segment.value > 0 && Number.isFinite(segment.cross))
}
