import { useLocalStorage } from '@vueuse/core'
import { watch, type Ref } from 'vue'

import type { ACPAgentID } from '@kalka/core/constants'
import { aiMessages } from '@kalka/vue'

import type { AgentChoice } from '@/app/ai/acp/offer'
import type { AgentChoices, Conversation } from '@/app/ai/chat/history/types'
import { toast } from '@/app/shell/ui'

import { agentOffers, refusedChoice } from './agent-offers'

/** What a new conversation starts with: the latest choice made for each agent. */
export const latestAgentChoices = useLocalStorage<AgentChoices>(
  'kalka:agent-choices',
  {},
  { shallow: true }
)

/** What the choices need from the history: the conversation that shows, and a place to keep them. */
interface ChoiceKeeper {
  current: Readonly<Ref<Conversation | null>>
  setAgentChoices: (choices: AgentChoices) => Promise<void>
}

const NOTHING_CHOSEN: AgentChoice = {}

/** The model and effort of each coding agent, kept with the conversation they were chosen in. */
export function createAgentChoices({ current, setAgentChoices }: ChoiceKeeper) {
  const inUse = () => current.value?.agentChoices ?? latestAgentChoices.value
  const choiceOf = (agent: ACPAgentID): AgentChoice => inUse()[agent] ?? NOTHING_CHOSEN

  function choose(agent: ACPAgentID, choice: AgentChoice): void {
    const next = { ...choiceOf(agent), ...choice }
    latestAgentChoices.value = { ...latestAgentChoices.value, [agent]: next }
    // A failed save shows in the history as its own error.
    setAgentChoices({ ...inUse(), [agent]: next }).catch(() => undefined)
  }

  // The menu goes back to what the agent really runs on.
  watch(refusedChoice, (refused) => {
    if (!refused) return
    const { agent, setting } = refused
    const kept = agentOffers.value[agent]?.[setting]?.current
    if (kept !== undefined) choose(agent, { [setting]: kept })
    toast.error(aiMessages.get().agentSettingRefused)
  })

  return { choiceOf, choose }
}
