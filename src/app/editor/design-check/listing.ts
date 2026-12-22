import type { LintFixRequest } from '@kalka/core/lint'

import type { DesignIssue } from './issues'

export const LINT_SCOPES = ['page', 'selection', 'document'] as const
/** Where the Lint panel looks: the current page, the selected layers, or every checked page. */
export type LintScope = (typeof LINT_SCOPES)[number]

/** What the Lint panel has to show below its toolbar. */
export type LintListing = 'checking' | 'issues' | 'nothing-selected' | 'filtered-out' | 'clean'

export interface LintListingFacts {
  scope: LintScope
  /** The current page has a result. */
  checked: boolean
  /** Other pages in scope still wait for theirs. */
  waiting: boolean
  selected: number
  /** Issues in scope, before the severity filter, and whether that filter leaves any out. */
  found: number
  filtered: boolean
  /** Rows on show, which stay as they were while the panel is hidden. */
  listed: number
}

export function lintListing(facts: LintListingFacts): LintListing {
  if (!facts.checked) return 'checking'
  if (facts.scope === 'selection' && facts.selected === 0) return 'nothing-selected'
  if (facts.listed > 0) return 'issues'
  if (facts.waiting) return 'checking'
  return facts.filtered && facts.found > 0 ? 'filtered-out' : 'clean'
}

/** The safe fixes a rule's issues offer together, on the layers that still exist. */
export function safeFixes(
  issues: readonly DesignIssue[],
  exists: (nodeId: string) => boolean
): LintFixRequest[] {
  return issues.flatMap(({ fix, nodeId }) => (fix && exists(nodeId) ? [{ nodeId, fix }] : []))
}
