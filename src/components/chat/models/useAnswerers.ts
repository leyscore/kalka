import { compact, partition } from 'es-toolkit/array'
import { computed } from 'vue'

import { ACP_AGENTS, AI_PROVIDERS, type ACPAgentID } from '@kalka/core/constants'
import { fuzzySearch, useAIMessages } from '@kalka/vue'

import { AGENT_DEFAULT, chosenOption } from '@/app/ai/acp/offer'
import { agentOffers } from '@/app/ai/chat/agent-offers'
import { useAIChat } from '@/app/ai/chat/use'
import {
  designModelProfile,
  designModelProfiles,
  isAgentModelProfile,
  modelConnection,
  setModelRoleAssignment,
  type AIModelProfile,
  type AIModelProfileId
} from '@/app/ai/models'
import { groupInOrder } from '@/components/ui/select/options'

/** One line of the menu: a model, and what runs it. */
export interface Answerer {
  key: string
  group: string
  name: string
  about: string
  provider: string
  /** How much it reads at once, when the agent says. */
  context?: string
  sees: boolean
  profileId: AIModelProfileId
  /** The model to give a coding agent that lets one be chosen. */
  model?: { agent: ACPAgentID; value: string }
}

/** The coding agent behind a model that was set up, if it is one. */
export function codingAgent(profile: AIModelProfile | null): ACPAgentID | null {
  const providerID = profile && modelConnection(profile.connectionId)?.providerID
  return ACP_AGENTS.find(({ id }) => `acp:${id}` === providerID)?.id ?? null
}

/** The model a profile runs on and who provides it, by the names the catalog gives them. */
function source(profile: AIModelProfile, providerID: string): string {
  const provider = AI_PROVIDERS.find(({ id }) => id === providerID)
  const model = profile.customModelID || profile.modelID
  const known = provider?.models.find(({ id }) => id === model)
  return compact([known?.name || model, provider?.name ?? providerID]).join(', ')
}

/** Who can answer in this conversation, down to the model, and who does. */
export function useAnswerers() {
  const t = useAIMessages()
  const { agentChoices } = useAIChat()

  function lineOf(profile: AIModelProfile, group: string): Answerer {
    const provider = modelConnection(profile.connectionId)?.providerID ?? ''
    return {
      key: profile.id,
      group,
      name: profile.name,
      about: source(profile, provider),
      provider,
      sees: profile.capabilities.includes('vision'),
      profileId: profile.id
    }
  }

  /** A connected agent: its models once it has said which, or the agent alone. */
  function agentLines(profile: AIModelProfile): Answerer[] {
    const alone = lineOf(profile, t.value.agentGroupConnected)
    const agent = codingAgent(profile)
    if (!agent) return [alone]
    const offer = agentOffers.value[agent]
    if (!offer?.model) {
      return [{ ...alone, about: offer ? t.value.agentOwnModel : t.value.agentModelsLater }]
    }
    return offer.model.options.map(({ about = '', context, name, value }) => ({
      ...alone,
      key: `${profile.id}/${value}`,
      group: profile.name,
      name: value === AGENT_DEFAULT ? t.value.thinkingDefault : name,
      about,
      context,
      model: { agent, value }
    }))
  }

  const answerers = computed(() => {
    const [connected, kalka] = partition(designModelProfiles(), isAgentModelProfile)
    return [
      ...kalka.map((profile) => lineOf(profile, t.value.agentGroupKalka)),
      ...connected.flatMap(agentLines)
    ]
  })

  const current = computed(() => {
    const profile = designModelProfile.value
    const agent = codingAgent(profile)
    const model =
      agent && chosenOption(agentOffers.value[agent]?.model, agentChoices.choiceOf(agent).model)
    return answerers.value.find(
      (line) => line.profileId === profile?.id && line.model?.value === model?.value
    )
  })

  /** What the button says: the model, and for an agent's default the model behind it. */
  const currentName = computed(() => {
    const line = current.value
    const isDefault = line?.model?.value === AGENT_DEFAULT
    return (isDefault && line.about) || line?.name || designModelProfile.value?.name
  })

  return {
    /** Every line, whoever runs it. */
    answerers,
    current,
    currentName,
    /** The lines a search leaves, under who runs them. */
    groupsFor(query: string): [string, Answerer[]][] {
      const term = query.trim()
      const found = term
        ? fuzzySearch(answerers.value, ['name', 'about', 'group'], term)
        : answerers.value
      return groupInOrder(found)
    },
    choose({ model, profileId }: Answerer): void {
      if (model) agentChoices.choose(model.agent, { model: model.value })
      setModelRoleAssignment('design', profileId)
    }
  }
}
