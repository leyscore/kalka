import type { ChatStatus } from 'ai'
import { computed, type Ref } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import { useAIMessages } from '@kalka/vue'

import { isConfigured } from '@/app/ai/chat/storage'
import { isChatWorking, type TeamAgent } from '@/app/ai/chat/team'
import { pendingQuestions } from '@/app/ai/questions/queue'
import { runAgentName } from '@/app/ai/tools/run'
import { follow, namedAgentColor, ownAgentColor, presenceOf } from '@/app/presence/registry'
import type { AgentBannerState } from '@/theme/chat/sky'

import { openDocumentStore } from './useAgentTeam'

/** The agent whose conversation is on screen, as the sky over the chat shows it. */
export function useAgentBanner(
  teammate: Readonly<Ref<TeamAgent | undefined>>,
  status: Readonly<Ref<ChatStatus>>
) {
  const t = useAIMessages()

  // Questions and the model to set up are the main chat's; a teammate only works or waits.
  const state = computed<AgentBannerState>(() => {
    const isMain = teammate.value === undefined
    if (isMain && pendingQuestions.value.length > 0) return 'waiting'
    if (isChatWorking(status.value)) return 'working'
    return isMain && !isConfigured.value ? 'offline' : 'ready'
  })

  const banner = computed(() => {
    const store = openDocumentStore()
    if (!store) return null
    const present = presenceOf(store).agents.value
    const name = teammate.value?.name ?? runAgentName(store) ?? t.value.designAgent
    const doing = present.find((agent) => agent.name === name)?.note
    const lines: Record<AgentBannerState, string> = {
      offline: t.value.agentNotConnected,
      ready: t.value.agentReady,
      waiting: t.value.agentWaiting,
      working: doing || t.value.agentWorking
    }
    return {
      name,
      state: state.value,
      status: lines[state.value],
      color: colorToCSS(namedAgentColor(store, name)),
      /** The rest at work, which the sky folds into one chip to keep to this agent. */
      others: present.flatMap((agent) =>
        agent.name === name || agent.status === 'idle'
          ? []
          : [
              {
                id: agent.id,
                name: agent.name,
                note: agent.note ?? '',
                color: colorToCSS(ownAgentColor(store, agent))
              }
            ]
      )
    }
  })

  /** Goes to another agent at work and keeps it in view. */
  function followAgent(agentId: string) {
    const store = openDocumentStore()
    if (store) follow(store, { kind: 'agent', agentId })
  }

  return { banner, followAgent }
}
