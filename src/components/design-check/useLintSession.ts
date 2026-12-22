import { nextTick, onScopeDispose, watch, type Ref } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import type { DesignIssue } from '@/app/editor/design-check/issues'
import type { LintScope } from '@/app/editor/design-check/listing'

/** Keeps the design check running for the panel while it is seen, and its canvas pointer honest. */
export function useLintSession(seen: () => boolean, scope: Readonly<Ref<LintScope>>) {
  const store = useEditorStore()
  const { designCheck } = store

  /** Points at an issue's layer on the canvas, which shows the current page and living layers. */
  function point(issue: DesignIssue | null) {
    const inView =
      issue?.pageId === store.state.currentPageId && store.graph.getNode(issue.nodeId) !== undefined
    designCheck.highlightIssue(inView ? issue : null)
  }

  function report(panel: boolean, document: boolean) {
    designCheck.panelVisible.value = panel
    designCheck.documentScope.value = document
    if (!panel) point(null)
  }

  watch([seen, scope] as const, ([panel, where]) => report(panel, panel && where === 'document'), {
    immediate: true
  })
  onScopeDispose(() => report(false, false))

  return { point }
}

/**
 * Brings the issue opened from elsewhere, such as its marker on the canvas, into view:
 * `uncover` makes sure it is listed, then its row is scrolled to in `list`.
 */
export function useIssueReveal(
  list: Readonly<Ref<HTMLElement | null>>,
  uncover: (issue: DesignIssue) => void
) {
  const { focusedIssueId, snapshot } = useEditorStore().designCheck

  watch(
    focusedIssueId,
    async (id) => {
      const issue = id && snapshot.value?.issues.find((candidate) => candidate.id === id)
      if (!issue) return
      uncover(issue)
      await nextTick()
      const row = list.value?.querySelector(`[data-issue-id="${CSS.escape(issue.id)}"]`)
      row?.scrollIntoView({ block: 'center' })
    },
    { flush: 'post' }
  )
}
