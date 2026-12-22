import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { chosenOption, type AgentOption } from '@/app/ai/acp/offer'
import { agentOffers } from '@/app/ai/chat/agent-offers'
import { chatThinkingLevel } from '@/app/ai/chat/thinking'
import { useAIChat } from '@/app/ai/chat/use'
import { designModelProfile, isAgentModelProfile, THINKING_LEVELS } from '@/app/ai/models'
import { thinkingLevelNames } from '@/app/ai/models/thinking'

import { codingAgent } from './useAnswerers'

/** How hard the model that answers thinks: the levels it has, and the one it is on. */
export function useEfforts() {
  const t = useAIMessages()
  const { agentChoices } = useAIChat()
  const agent = computed(() => codingAgent(designModelProfile.value))
  const names = computed(
    () => new Map(Object.entries({ ...thinkingLevelNames(t.value), max: t.value.thinkingMax }))
  )
  /** A level by the name the app gives it, or the agent's for one of its own. */
  const label = ({ value, name }: AgentOption) => names.value.get(value) ?? name

  const setting = computed(() => agent.value && agentOffers.value[agent.value]?.effort)

  const efforts = computed(() => {
    if (agent.value) {
      const options = setting.value?.options ?? []
      return options.map((option) => ({ value: option.value, label: label(option) }))
    }
    // Pi keeps the level of its own settings.
    if (isAgentModelProfile(designModelProfile.value)) return []
    return THINKING_LEVELS.map((value) => ({
      value: value as string,
      label: names.value.get(value) ?? value
    }))
  })

  const effort = computed<string | undefined>({
    get() {
      if (!agent.value) return chatThinkingLevel.value
      const { effort: choice } = agentChoices.choiceOf(agent.value)
      return chosenOption(setting.value ?? undefined, choice)?.value
    },
    set(value) {
      if (value === undefined) return
      if (agent.value) agentChoices.choose(agent.value, { effort: value })
      else {
        const level = THINKING_LEVELS.find((known) => known === value)
        if (level) chatThinkingLevel.value = level
      }
    }
  })
  const effortName = computed(
    () => efforts.value.find(({ value }) => value === effort.value)?.label
  )

  return { efforts, effort, effortName }
}
