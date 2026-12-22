import type { Component } from 'vue'

import type { LintFixRequest } from '@kalka/core/lint'

import type { IssueAction, IssueSwatch } from '@/app/editor/design-check/format'
import type { DesignIssue, DesignIssueGroup } from '@/app/editor/design-check/issues'

/** How one issue reads in the list. */
export interface IssueLine {
  layer: string
  icon: Component
  detail: string | null
  swatch: IssueSwatch | null
  /** The fix offered beside it. */
  action: IssueAction | null
  /** The page its layer is on, when that is not the current one. */
  page: string | null
  /** The layer, or one around it, is hidden. */
  hidden: boolean
  /** The layer is gone since the check. */
  missing: boolean
  selected: boolean
}

/** A rule's issues under its name. */
export interface RuleIssues extends DesignIssueGroup {
  title: string
  help: string | null
  /** Safe fixes, applied together from the rule's header. */
  fixes: LintFixRequest[]
}

/** What the list's rows ask of the panel they are in. */
export interface IssueListHost {
  /** Read by each row for itself, so an edit redraws only the rows of the layers it touched. */
  describe: (issue: DesignIssue) => IssueLine
  open: (issue: DesignIssue) => void
  /** Shows the issue's layer on the canvas; `null` stops showing it. */
  point: (issue: DesignIssue | null) => void
  fix: (requests: readonly LintFixRequest[]) => void
  turnOff: (ruleId: string) => void
}
