import { useAIMessages } from '@kalka/vue'

import { modelProviderName } from '@/app/ai/models/provider-name'
import { isOnboardingAgent, type PlannedRole } from '@/app/ai/models/settings/onboarding/plan'

/** Says what a role runs on: which model, and whose. */
export function useChoiceWords() {
  const ai = useAIMessages()
  return (choice: PlannedRole): string => {
    if (!choice) return ai.value.noModel
    if (choice === 'design') return ai.value.modelRoleUseDesign
    const { providerID, modelID, name } = choice
    const provider = modelProviderName(providerID)
    if (isOnboardingAgent(providerID)) return `${provider} · ${ai.value.aiSetupAgentModel}`
    // A server's model has no name yet, or only the server's.
    return !modelID || name === provider ? provider : `${name} · ${provider}`
  }
}
