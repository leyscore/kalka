import { computed, ref } from 'vue'

import { useDesignCheckMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { isSystemIssue, ruleHelp, ruleTitle } from '@/app/editor/design-check/format'
import {
  countIssues,
  DESIGN_ISSUE_SEVERITIES,
  groupIssuesByRule,
  issuesWithin,
  type DesignIssue,
  type DesignIssueSeverity
} from '@/app/editor/design-check/issues'
import { lintListing, safeFixes, type LintScope } from '@/app/editor/design-check/listing'

import type { RuleIssues } from './types'

/**
 * The issues the Lint panel lists: those in the chosen scope, of the chosen severities, by rule.
 * `frozen` keeps the last list while nobody sees it.
 */
export function useIssueList(options: {
  frozen: () => boolean
  exists: (nodeId: string) => boolean
}) {
  const store = useEditorStore()
  const messages = useDesignCheckMessages()
  const { snapshot, pages } = store.designCheck

  const scope = ref<LintScope>('page')
  const severities = ref<DesignIssueSeverity[]>([...DESIGN_ISSUE_SEVERITIES])

  /** The current page's issues, or null until it is checked. */
  const live = computed(() => {
    const latest = snapshot.value
    return latest?.pageId === store.state.currentPageId ? latest.issues : null
  })

  function issuesOf(pageId: string): readonly DesignIssue[] {
    const issues =
      pageId === store.state.currentPageId ? live.value : pages.results.value.get(pageId)
    return issues ?? []
  }

  const found = computed(() => {
    if (scope.value === 'document') {
      return store.graph.getPages().flatMap(({ id }) => issuesOf(id))
    }
    const onPage = live.value ?? []
    if (scope.value === 'page') return onPage
    return issuesWithin(onPage, store.graph, store.state.selectedIds)
  })

  const rules = computed<RuleIssues[]>((shown) => {
    if (shown && options.frozen()) return shown
    const wanted = new Set(severities.value)
    return groupIssuesByRule(found.value.filter(({ severity }) => wanted.has(severity))).map(
      (rule) => {
        const system = rule.issues.some(isSystemIssue)
        return {
          ...rule,
          title: ruleTitle(rule.ruleId, messages.value, system),
          help: ruleHelp(rule.ruleId, messages.value, system),
          fixes: safeFixes(rule.issues, options.exists)
        }
      }
    )
  })

  const listing = computed(() =>
    lintListing({
      scope: scope.value,
      checked: live.value !== null,
      waiting: scope.value === 'document' && pages.queued.value.length > 0,
      selected: store.state.selectedIds.size,
      found: found.value.length,
      filtered: severities.value.length < DESIGN_ISSUE_SEVERITIES.length,
      listed: rules.value.length
    })
  )

  /** Says which pages of a large file the document's list leaves out, as they are not loaded. */
  const note = computed(() => {
    const count = scope.value === 'document' ? pages.notLoaded.value.length : 0
    return count > 0 ? messages.value.documentUnchecked({ count }) : null
  })

  function show(severity: DesignIssueSeverity) {
    if (!severities.value.includes(severity)) severities.value = [...severities.value, severity]
  }

  return {
    scope,
    severities,
    counts: computed(() => countIssues(found.value)),
    rules,
    listing,
    note,
    show,
    showAll: () => {
      severities.value = [...DESIGN_ISSUE_SEVERITIES]
    }
  }
}
