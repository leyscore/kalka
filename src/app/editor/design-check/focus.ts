import { ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

import { issueHighlight, worstIssue, type DesignIssue } from './issue'

/**
 * Leads from an issue to its layer and back: a row outlines and selects its layer, a canvas
 * marker outlines its layers and brings up its row.
 */
export function createIssueFocus(editor: Editor, shownIssues: () => readonly DesignIssue[]) {
  /** The issue whose row the panel brings into view. */
  const focusedIssueId = ref<string | null>(null)

  function worstOn(layerIds: readonly string[]): DesignIssue | null {
    const layers = new Set(layerIds)
    return worstIssue(shownIssues().filter(({ nodeId }) => layers.has(nodeId))) ?? null
  }

  function highlightIssue(issue: DesignIssue | null) {
    editor.setDesignIssueHighlight(issue && issueHighlight(issue))
  }

  /** Drops the focus and the outline, as when their page is left. */
  const clear = () => {
    focusedIssueId.value = null
    highlightIssue(null)
  }

  return {
    clear,
    focusedIssueId,
    highlightIssue,

    /** Outlines what a marker under the pointer is about: its first layer, when it has several. */
    highlightMarker(layerIds: readonly string[] | null) {
      highlightIssue(layerIds && worstOn(layerIds.slice(0, 1)))
    },

    /** Selects the layers of a marker that was clicked, and focuses the worst of their issues. */
    openMarker(layerIds: readonly string[]) {
      const layers = layerIds.filter((id) => editor.graph.getNode(id))
      if (layers.length === 0) return
      editor.select(layers)
      focusedIssueId.value = worstOn(layers)?.id ?? null
    },

    /** Shows the layer of an issue, on its page, selected. */
    async openIssue({ id, nodeId, pageId }: DesignIssue) {
      const isElsewhere = pageId !== editor.state.currentPageId
      if (isElsewhere && editor.graph.getNode(pageId)) await editor.switchPage(pageId)
      // Only now: leaving a page drops the focus.
      focusedIssueId.value = id
      if (!editor.graph.getNode(nodeId)) return
      editor.select([nodeId])
      editor.revealNodes([nodeId])
    }
  }
}
