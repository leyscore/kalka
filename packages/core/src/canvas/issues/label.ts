import type { Size } from '@kalka/scene-graph/primitives'

import { ISSUE_MARKER } from '#core/constants'

import type { DesignIssueSeverity } from './types'

/** How wide a marker's text is drawn. */
export type MeasureLabel = (text: string) => number

const SEVERITIES: readonly DesignIssueSeverity[] = ['info', 'warning', 'error']

/** Higher for what is worse, from 1. */
export function issueSeverityRank(severity: DesignIssueSeverity): number {
  return SEVERITIES.indexOf(severity) + 1
}

/** What a marker says: how many issues there are, or just that there is one. */
export function issueMarkerLabel(count: number): string {
  if (count > ISSUE_MARKER.maxCount) return `${ISSUE_MARKER.maxCount}+`
  return count > 1 ? `${count}` : '!'
}

/** A marker is a circle that grows into a pill with its count. */
export function markerSize(count: number, measure: MeasureLabel): Size {
  const { height, paddingX } = ISSUE_MARKER
  const pill = Math.ceil(measure(issueMarkerLabel(count)) + 2 * paddingX)
  return { width: Math.max(pill, height), height }
}
