import type { Linter, LintMessage, PageLint } from '@kalka/core/lint'
import type { SceneGraph } from '@kalka/scene-graph'

import { pageIssues, type DesignIssue } from './issue'

/**
 * Checks the page on screen after every edit. It keeps the lint of the page from one check to the
 * next, so an edit costs a look at the layers it touched rather than at the whole page.
 */
export class OpenPageCheck {
  private lint: PageLint | null = null
  /** What the lint is of: another graph or other rules take another lint. */
  private subject: { linter: Linter; graph: SceneGraph } | null = null
  private last: { findings: readonly LintMessage[]; issues: DesignIssue[] } | null = null

  /** The issues of the page now; the very list `shown` when nothing about them changed. */
  check(
    linter: Linter,
    graph: SceneGraph,
    pageId: string,
    shown: readonly DesignIssue[]
  ): DesignIssue[] {
    const { messages: findings } = this.lintOf(linter, graph, pageId).check()
    if (this.last?.findings === findings && this.last.issues === shown) return this.last.issues
    const issues = pageIssues(pageId, findings, shown)
    this.last = { findings, issues }
    return issues
  }

  /** Notes an edit to a layer, and the container it was in when it moved or went. */
  touch(layerId: string, formerParentId?: string | null): void {
    this.lint?.touch(layerId, formerParentId)
  }

  /** Has the next check look at the whole page. */
  forget(): void {
    this.lint = null
  }

  private lintOf(linter: Linter, graph: SceneGraph, pageId: string): PageLint {
    const { lint, subject } = this
    if (lint?.pageId === pageId && subject?.linter === linter && subject.graph === graph)
      return lint
    this.subject = { linter, graph }
    this.lint = linter.lintPage(graph, pageId)
    return this.lint
  }
}
