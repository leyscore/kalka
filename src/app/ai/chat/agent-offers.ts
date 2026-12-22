import { useLocalStorage } from '@vueuse/core'
import { shallowRef } from 'vue'

import type { ACPAgentID } from '@kalka/core/constants'

import type { AgentOffer, AgentSettingName } from '@/app/ai/acp/offer'

/**
 * What each coding agent offered when it last ran, so its models can be chosen before it has
 * started again.
 */
export const agentOffers = useLocalStorage<Partial<Record<ACPAgentID, AgentOffer>>>(
  'kalka:agent-offers',
  {},
  { shallow: true }
)

export function rememberOffer(agent: ACPAgentID, offer: AgentOffer): void {
  agentOffers.value = { ...agentOffers.value, [agent]: offer }
}

/** A choice an agent refused. Each refusal is a new object, so the same one twice is two. */
export interface RefusedChoice {
  agent: ACPAgentID
  setting: AgentSettingName
}

export const refusedChoice = shallowRef<RefusedChoice | null>(null)

export function refuseAgentChoice(agent: ACPAgentID, setting: AgentSettingName): void {
  refusedChoice.value = { agent, setting }
}
