import type { LintMessage } from '@kalka/core/lint'

import { pageIssues, type DesignIssue } from '@/app/editor/design-check/issue'

/** What the linter says when `ruleId` finds something on a layer. */
export function finding(
  ruleId: string,
  nodeId: string,
  severity: LintMessage['severity'] = 'warning',
  more: Partial<LintMessage> = {}
): LintMessage {
  return { ruleId, nodeId, severity, message: '', nodeName: nodeId, nodePath: [nodeId], ...more }
}

/** The issues of a page called `page`. */
export function issuesOf(...findings: LintMessage[]): DesignIssue[] {
  return pageIssues('page', findings)
}
