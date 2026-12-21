import { computed } from 'vue'

import { runAgentId } from '@/app/ai/tools'
import { presenceOf } from '@/app/presence/registry'
import { activeTab } from '@/app/tabs'

/** The page the chat's reply works on, while you look at a different one. */
export interface ChatRunLocation {
  agent: string
  page: string
  open: () => void
}

export function useChatRunLocation() {
  return computed((): ChatRunLocation | null => {
    const tab = activeTab.value
    if (!tab || tab.kind === 'home') return null
    const { store } = tab
    const lead = runAgentId(store)
    const agent = presenceOf(store).agents.value.find(({ id }) => id === lead)
    const pageId = agent?.status === 'idle' ? null : agent?.pageId
    if (!agent || !pageId || pageId === store.state.currentPageId) return null
    const page = store.graph.getNode(pageId)?.name
    return page ? { agent: agent.name, page, open: () => void store.switchPage(pageId) } : null
  })
}
