import type { PlacedIssueMarker } from '@kalka/core/canvas'
import type { Vector } from '@kalka/scene-graph'

import { isProblem, mildness, type DesignIssue } from './issue'

/** Issues a marker's tooltip lists before it counts the rest. */
const LISTED = 4

export type CanvasEdge = 'left' | 'right' | 'top' | 'bottom'

/** The edge a pin sits on, by the stronger axis of the way to its layer. */
export function edgeTowards({ x, y }: Vector): CanvasEdge {
  if (Math.abs(x) < Math.abs(y)) return y < 0 ? 'top' : 'bottom'
  return x < 0 ? 'left' : 'right'
}

export interface MarkerSummary {
  listed: DesignIssue[]
  /** Issues left out of `listed`. */
  more: number
}

/** The worst of what a marker counts: errors and warnings, as suggestions earn no marker. */
export function summarizeMarker(
  { nodeIds }: Pick<PlacedIssueMarker, 'nodeIds'>,
  issues: readonly DesignIssue[]
): MarkerSummary {
  const counted = issues
    .filter((issue) => isProblem(issue) && nodeIds.includes(issue.nodeId))
    .toSorted((a, b) => mildness(a) - mildness(b))
  return { listed: counted.slice(0, LISTED), more: Math.max(counted.length - LISTED, 0) }
}
