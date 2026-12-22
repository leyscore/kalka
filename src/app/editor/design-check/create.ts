import { useTimeoutFn } from '@vueuse/core'
import { isEqual } from 'es-toolkit/predicate'
import { computed, ref, shallowRef, watch } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { isFigPagePending } from '@kalka/core/io/formats/fig'
import { createLinter, type LintConfig, type LintFixRequest } from '@kalka/core/lint'

import type { AppEditorState } from '@/app/editor/session/types'
import { appPreferences } from '@/app/settings/preferences/store'

import { followEdits } from './edits'
import { createIssueFocus } from './focus'
import { issueMarkers, pageIssues, type DesignIssue } from './issue'
import { OpenPageCheck } from './open-page'
import { createPageChecks, pageOf } from './pages'

/** How long edits must have stopped before the page on screen is checked, in milliseconds. */
const QUIET_MS = 180

/** What is wrong on the page on screen, as of its last check. */
export interface DesignCheckSnapshot {
  pageId: string
  issues: DesignIssue[]
}

/** The linter for the rules the user chose; another one only when these change. */
function useChosenLinter() {
  const config = computed<LintConfig>((last) => {
    const { preset, disabledRules } = appPreferences.value.designCheck
    const rules = Object.fromEntries(disabledRules.map((rule) => [rule, 'off' as const]))
    const chosen: LintConfig = { extends: preset, rules }
    return last && isEqual(last, chosen) ? last : chosen
  })
  return computed(() => createLinter({ config: config.value }))
}

/**
 * Checks the design of a document while someone looks at the result: in the Lint panel, or as
 * markers on the canvas. The page on screen is checked each time edits pause, the others in the
 * background, and only when the page list or the panel shows them.
 */
export function createDesignCheck(editor: Editor, state: AppEditorState) {
  const linter = useChosenLinter()
  const snapshot = shallowRef<DesignCheckSnapshot | null>(null)
  const openPage = new OpenPageCheck()

  /** Whether the Lint panel is on screen, and whether it lists the whole document. */
  const panelVisible = ref(false)
  const documentScope = ref(false)
  /** Whether this document goes without markers whatever the user chose, as the demo does. */
  const markersMuted = ref(false)
  const showMarkers = computed(
    () => appPreferences.value.designCheck.showOnCanvas && !markersMuted.value
  )
  const enabled = computed(() => panelVisible.value || showMarkers.value)
  const everyPage = computed(() => showMarkers.value || (panelVisible.value && documentScope.value))

  const pages = createPageChecks({
    graph: () => editor.graph,
    currentPageId: () => state.currentPageId,
    isPending: (pageId) => isFigPagePending(editor.graph, pageId),
    isBusy: () => editor.isInteractiveEditing(),
    check(pageId) {
      const { messages } = linter.value.lintGraph(editor.graph, [pageId])
      return pageIssues(pageId, messages, pages.results.value.get(pageId))
    }
  })
  const focus = createIssueFocus(editor, () => snapshot.value?.issues ?? [])

  const quiet = useTimeoutFn(checkNow, QUIET_MS, { immediate: false })

  function checkNow() {
    quiet.stop()
    if (!enabled.value) return
    if (editor.isInteractiveEditing()) {
      quiet.start()
      return
    }
    const pageId = state.currentPageId
    const last = snapshot.value?.pageId === pageId ? snapshot.value.issues : undefined
    const shown = last ?? pages.results.value.get(pageId) ?? []
    const issues = openPage.check(linter.value, editor.graph, pageId, shown)
    if (issues !== last) snapshot.value = { pageId, issues }
  }

  function follow() {
    const { graph } = editor
    return followEdits(graph, {
      layer: (id, formerParentId) => openPage.touch(id, formerParentId),
      pageOf: (id) => pages.invalidate(pageOf(graph, id))
    })
  }
  let stopFollowing = follow()

  const stopWaitingForDocument = editor.onEditorEvent('graph:replaced', () => {
    stopFollowing()
    stopFollowing = follow()
    markersMuted.value = false
    snapshot.value = null
    openPage.forget()
    if (everyPage.value) pages.restart()
    // The document is drawn first.
    if (enabled.value) quiet.start()
  })

  watch(
    enabled,
    (on) => {
      if (on) return checkNow()
      quiet.stop()
      snapshot.value = null
      editor.clearDesignIssues()
    },
    { immediate: true }
  )
  watch(linter, () => {
    checkNow()
    if (everyPage.value) pages.restart()
  })
  watch(everyPage, (on) => (on ? pages.restart() : pages.stop()), { immediate: true })
  watch(snapshot, (found) => found && pages.report(found.pageId, found.issues))
  watch(
    () => state.currentPageId,
    () => {
      focus.clear()
      checkNow()
    }
  )
  watch(
    () => state.sceneVersion,
    () => enabled.value && quiet.start()
  )
  watch([snapshot, showMarkers], ([found, show]) => {
    const isOnScreen = found?.pageId === state.currentPageId
    editor.setDesignIssueMarkers(show && isOnScreen ? issueMarkers(found.issues) : [])
  })

  return {
    snapshot,
    pages,
    enabled,
    panelVisible,
    documentScope,
    focusedIssueId: focus.focusedIssueId,
    highlightIssue: focus.highlightIssue,
    highlightMarker: focus.highlightMarker,
    openIssue: focus.openIssue,
    openMarker: focus.openMarker,

    /** Applies fixes as one step to undo, and checks at once, so that fixed rows go. */
    applyFixes(requests: readonly LintFixRequest[]) {
      if (editor.applyLintFixes(requests) > 0) checkNow()
    },

    /** Leaves the open document without markers; the next one has them again. */
    muteMarkers() {
      markersMuted.value = true
    },

    dispose() {
      quiet.stop()
      pages.stop()
      stopFollowing()
      stopWaitingForDocument()
    }
  }
}

export type DesignCheck = ReturnType<typeof createDesignCheck>
