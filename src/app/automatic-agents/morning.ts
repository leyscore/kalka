import { useWindowFocus } from '@vueuse/core'
import { onScopeDispose, watch } from 'vue'

import { isConfigured } from '@/app/ai/chat/storage'
import type { EditorStore } from '@/app/editor/active-store'

import { isMorningDue, skipThisMorning } from './day'
import { startAutomaticAgents } from './run'
import { agentsFor } from './settings'

/**
 * Starts the morning's agents, once a day, in the first document with something in it that comes
 * on screen. A window left open overnight starts them when the person comes back to it.
 */
export function useMorningAgents(store: EditorStore): void {
  const focused = useWindowFocus()
  let shown = true
  watch(
    [() => store.state.preparation, focused, isConfigured],
    async ([preparing, inFront, configured]) => {
      if (preparing || !inFront || !configured) return
      await store.canvasReady
      if (!shown || !isMorningDue()) return
      if (store.graph.getChildren(store.state.currentPageId).length === 0) return
      const agents = agentsFor('morning')
      if (agents.length === 0) return
      skipThisMorning()
      startAutomaticAgents(store, agents)
    },
    { immediate: true }
  )
  onScopeDispose(() => (shown = false))
}
