import { AI_PROVIDERS, KALKA_AI_PROVIDER_ID } from '@kalka/core/constants'

import {
  createModelProfileDraft,
  designModelProfiles,
  modelConnection,
  saveModelProfileDraft,
  setModelRoleAssignment,
  type AIModelProfile
} from '@/app/ai/models'

/**
 * Make Kalka AI the Design model: the model it already has, or a new one on Kalka AI's default
 * model. Nothing to paste: the Cloud workspace's AI credits pay for it.
 */
export function useKalkaAIForDesign(): AIModelProfile {
  const existing = designModelProfiles().find(
    (profile) => modelConnection(profile.connectionId)?.providerID === KALKA_AI_PROVIDER_ID
  )
  const provider = AI_PROVIDERS.find((definition) => definition.id === KALKA_AI_PROVIDER_ID)
  const model = provider?.models.find((option) => option.id === provider.defaultModel)
  const profile =
    existing ??
    saveModelProfileDraft({
      ...createModelProfileDraft(),
      profileId: null,
      sourceConnectionId: null,
      name: model ? `Kalka AI, ${model.name}` : 'Kalka AI',
      providerID: KALKA_AI_PROVIDER_ID,
      modelID: provider?.defaultModel ?? '',
      customModelID: '',
      customBaseURL: '',
      capabilities: ['tools', 'vision']
    })
  setModelRoleAssignment('design', profile.id)
  return profile
}
