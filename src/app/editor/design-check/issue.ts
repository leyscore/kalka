import { minBy } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type {
  DesignIssueHighlight,
  DesignIssueMarker,
  DesignIssueSeverity
} from '@kalka/core/canvas'
import type { LintMessage } from '@kalka/core/lint'
import type { SceneGraph } from '@kalka/scene-graph'

export type { DesignIssueSeverity }

/** What a design rule found on a layer. */
export interface DesignIssue extends LintMessage {
  /** The same for a finding from one check to the next. */
  id: string
  pageId: string
}

/** All that one rule found, which is as severe as its first finding. */
export interface RuleIssues extends Pick<DesignIssue, 'ruleId' | 'severity'> {
  issues: DesignIssue[]
}

export type DesignIssueCounts = Record<DesignIssueSeverity, number>

/** From worst to mildest. */
export const DESIGN_ISSUE_SEVERITIES: readonly DesignIssueSeverity[] = ['error', 'warning', 'info']

/** How far a severity is from the worst one, to sort by. */
export function mildness({ severity }: Pick<DesignIssue, 'severity'>): number {
  return DESIGN_ISSUE_SEVERITIES.indexOf(severity)
}

/** The first of the worst issues. */
export function worstIssue(issues: readonly DesignIssue[]): DesignIssue | undefined {
  return minBy(issues, mildness)
}

/**
 * Whether an issue is marked on the canvas and on its layer. Suggestions are not: there are
 * enough of them to hide the problems that need attention.
 */
export function isProblem({ severity }: DesignIssue): boolean {
  return severity !== 'info'
}

/** Sorts issues into lists, which keep the order of the issues and come in the order they start. */
export function gatherIssues(
  issues: readonly DesignIssue[],
  key: 'ruleId' | 'nodeId'
): Map<string, DesignIssue[]> {
  const lists = new Map<string, DesignIssue[]>()
  for (const issue of issues) {
    const list = lists.get(issue[key])
    if (list) list.push(issue)
    else lists.set(issue[key], [issue])
  }
  return lists
}

/**
 * Turns what the linter says of a page into issues. A rule can find several things on one layer,
 * so an issue is known by its rule, its layer and its place among those. One that says the same
 * as in the `last` check is given as it was then, and what shows it has nothing to redo.
 */
export function pageIssues(
  pageId: string,
  findings: readonly LintMessage[],
  last: readonly DesignIssue[] = []
): DesignIssue[] {
  const known = new Map(last.map((issue) => [issue.id, issue]))
  const places = new Map<string, number>()
  return findings.map((finding) => {
    const subject = `${finding.ruleId}:${finding.nodeId}`
    const place = places.get(subject) ?? 0
    places.set(subject, place + 1)
    const issue: DesignIssue = { ...finding, id: `${subject}:${place}`, pageId }
    const same = known.get(issue.id)
    return same && isEqual(same, issue) ? same : issue
  })
}

export function countIssues(issues: readonly DesignIssue[]): DesignIssueCounts {
  const count = (of: DesignIssueSeverity) => issues.filter(({ severity }) => severity === of).length
  return { error: count('error'), warning: count('warning'), info: count('info') }
}

/** The issues of each rule: the worst rules first, then those found most often. */
export function issuesByRule(issues: readonly DesignIssue[]): RuleIssues[] {
  const rules = Array.from(gatherIssues(issues, 'ruleId'), ([ruleId, found]) => ({
    ruleId,
    severity: found[0].severity,
    issues: found
  }))
  return rules.sort(
    (a, b) =>
      mildness(a) - mildness(b) ||
      b.issues.length - a.issues.length ||
      a.ruleId.localeCompare(b.ruleId)
  )
}

/** The issues on some layers and on all that these contain. */
export function issuesInside(
  layerIds: ReadonlySet<string>,
  issues: readonly DesignIssue[],
  graph: Pick<SceneGraph, 'closest'>
): DesignIssue[] {
  if (layerIds.size === 0) return []
  return issues.filter(
    ({ nodeId }) =>
      layerIds.has(nodeId) || graph.closest(nodeId, ({ id }) => layerIds.has(id)) !== undefined
  )
}

/** A canvas marker for each layer with a problem. */
export function issueMarkers(issues: readonly DesignIssue[]): DesignIssueMarker[] {
  return Array.from(gatherIssues(issues.filter(isProblem), 'nodeId'), ([nodeId, found]) => ({
    nodeId,
    severity: found.some(({ severity }) => severity === 'error') ? 'error' : 'warning',
    count: found.length
  }))
}

/** What to outline on the canvas for an issue: the layer, and the size a target should have. */
export function issueHighlight(issue: DesignIssue): DesignIssueHighlight {
  const { nodeId, severity, ruleId, data } = issue
  const side = ruleId === 'touch-target-size' ? data?.minSize : undefined
  const minSize = typeof side === 'number' && side ? { width: side, height: side } : undefined
  return { nodeId, severity, minSize }
}
