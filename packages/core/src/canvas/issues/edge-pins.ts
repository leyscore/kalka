import { orderBy } from 'es-toolkit/array'

import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { ISSUE_EDGE_PIN, ISSUE_MARKER } from '#core/constants'

import { areClose, bottom, placeInside, right } from './boxes'
import { issueSeverityRank, markerSize, type MeasureLabel } from './label'
import type { DesignIssueMarker, PlacedIssueMarker } from './types'

/** An issue out of sight, seen from the middle of the view. */
export interface DistantIssue {
  marker: DesignIssueMarker
  direction: Vector
  distance: number
  /** Where the way to it leaves the view. */
  exit: Vector
}

/** Looks from the middle of `area` towards a point outside it. */
export function lookTowards(area: Rect, target: Vector): Omit<DistantIssue, 'marker'> {
  const [halfWidth, halfHeight] = [area.width / 2, area.height / 2]
  const middle = { x: area.x + halfWidth, y: area.y + halfHeight }
  const [dx, dy] = [target.x - middle.x, target.y - middle.y]
  const distance = Math.hypot(dx, dy) || 1
  const direction = { x: dx / distance, y: dy / distance }
  const until = (half: number, step: number) => (step === 0 ? Infinity : half / Math.abs(step))
  const reach = Math.min(until(halfWidth, direction.x), until(halfHeight, direction.y))
  const exit = { x: middle.x + direction.x * reach, y: middle.y + direction.y * reach }
  return { direction, distance, exit }
}

/** The nearer of the two sides of an obstacle a pin fits on, along the edge it is on. */
function besideObstacle(
  at: number,
  length: number,
  [from, to]: readonly [number, number],
  [areaFrom, areaTo]: readonly [number, number]
): number {
  const before = from - ISSUE_MARKER.mergeWithin - length
  const after = to + ISSUE_MARKER.mergeWithin
  const goesBefore = before >= areaFrom && Math.abs(before - at) <= Math.abs(after - at)
  return goesBefore ? before : Math.min(after, areaTo - length)
}

/** Slides a pin along its edge of the view, past the interface floating over it. */
function slideClear(pin: Rect, area: Rect, obstacles: readonly Rect[]): Rect {
  return obstacles.reduce((at, obstacle) => {
    if (!areClose(at, obstacle, ISSUE_MARKER.mergeWithin)) return at
    if (at.y <= area.y + 1 || bottom(at) >= bottom(area) - 1) {
      const across = [obstacle.x, right(obstacle)] as const
      return { ...at, x: besideObstacle(at.x, at.width, across, [area.x, right(area)]) }
    }
    const along = [obstacle.y, bottom(obstacle)] as const
    return { ...at, y: besideObstacle(at.y, at.height, along, [area.y, bottom(area)]) }
  }, pin)
}

/**
 * Pins the issues out of sight to the edge of the view, in their direction. Pins close to each
 * other join under the most severe of their issues.
 */
export function layoutEdgePins(
  issues: readonly DistantIssue[],
  area: Rect,
  obstacles: readonly Rect[],
  measure: MeasureLabel
): PlacedIssueMarker[] {
  const place = (exit: Vector, count: number): Rect => {
    const size = markerSize(count, measure)
    const at = placeInside(area, exit.x - size.width / 2, exit.y - size.height / 2, size)
    return slideClear(at, area, obstacles)
  }
  const pins: PlacedIssueMarker[] = []
  // In this order a pin leads with the issue whose color it has, and lists the rest as promised.
  const worstFirst = orderBy(
    issues,
    [({ marker }) => issueSeverityRank(marker.severity), 'distance'],
    ['desc', 'asc']
  )
  for (const { marker, direction, exit } of worstFirst) {
    const { nodeId, severity, count } = marker
    const rect = place(exit, count)
    const pin = pins.find((other) => areClose(other.rect, rect, ISSUE_EDGE_PIN.mergeWithin))
    if (pin) {
      pin.nodeIds.push(nodeId)
      pin.count += count
      pin.rect = place(pin.anchor, pin.count)
    } else {
      const key = `edge:${nodeId}`
      pins.push({ key, nodeIds: [nodeId], severity, count, rect, anchor: exit, direction })
    }
  }
  return pins
}
