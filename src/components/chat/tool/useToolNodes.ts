import { computed } from 'vue'

import { getActiveEditorStoreOrNull, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { focusNodesOnTheirPage } from '@/app/editor/selection/focus'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import { useLayersLive } from '@/components/chat/tool/context'

/** A call can touch hundreds of layers; the first few are enough to find the work. */
const MAX_CHIPS = 8

export interface ToolNode {
  id: string
  label: string
  /** Whether the layer is still in the open document, so it can be shown. */
  present: boolean
}

/** The layers a tool call touched, by their names in the open document, and the way to one. */
export function useToolNodes(ids: () => readonly string[]) {
  const live = useLayersLive()
  const editor = useActiveEditorStoreRef()

  const nodes = computed(() => {
    const graph = live() ? editor.value?.graph : undefined
    // The graph is not reactive; the scene version changes with every edit to it.
    void editor.value?.state.sceneVersion
    return ids()
      .slice(0, MAX_CHIPS)
      .map((id): ToolNode => {
        const layer = graph?.getNode(id)
        return { id, label: layer?.name || id, present: !!layer && layer.type !== 'CANVAS' }
      })
  })

  async function show(id: string) {
    const store = live() ? getActiveEditorStoreOrNull() : null
    if (!store) return
    try {
      await focusNodesOnTheirPage(store, [id])
    } catch (cause) {
      const failure = cause instanceof Error ? cause : new Error(String(cause))
      // A newer page switch takes over from this one, which is no failure.
      if (failure.name === 'AbortError') return
      toast.error(notificationMessages.get().operationFailed({ error: failure.message }))
    }
  }

  return { nodes, show }
}
