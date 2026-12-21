import { computed } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import { layerIssueMarks } from '@/app/editor/design-check/layers'
import { appPreferences } from '@/app/settings/preferences/store'

/**
 * The design issues to mark on the current page's layers, by layer. There are none while
 * View → Design issues hides them on the canvas, nor until the page itself was checked.
 */
export function useLayerIssues(store: EditorStore) {
  return computed(() => {
    const checked = store.designCheck.snapshot.value
    const { showOnCanvas } = appPreferences.value.designCheck
    if (!showOnCanvas || checked?.pageId !== store.state.currentPageId) return undefined
    return layerIssueMarks(checked.issues, store.graph)
  })
}
