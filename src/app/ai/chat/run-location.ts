import { computed } from 'vue'

import { runAgentId } from '@/app/ai/tools'
import { presenceOf } from '@/app/presence/registry'
import { activeTab } from '@/app/tabs'

/** Where the chat's reply works while you look at another page: null when you are there. */
export function useChatRunLocation() {
  return computed(() => {
    const tab = activeTab.value
    if (!tab || tab.kind === 'home') return null
    const { store } = tab
    const lead = runAgentId(store)
    const agent = presenceOf(store).agents.value.find(({ id }) => id === lead)
    const pageId = agent?.status === 'idle' ? null : agent?.pageId
    if (!agent || !pageId || pageId === store.state.currentPageId) return null
    const page = store.graph.getNode(pageId)?.name
    if (!page) return null
    return {
      page,
      agent: agent.name,
      /** Takes your view there. */
      open: () => void store.switchPage(pageId)
    }
  })
}
