import { KALKA_AI_PROVIDER_ID } from '@kalka/core/constants'

import {
  createModelProfileDraft,
  designModelProfiles,
  modelConnection,
  saveModelProfileDraft,
  setModelRoleAssignment,
  type AIModelProfile
} from '@/app/ai/models'
import { curatedModel, providerDefinition } from '@/app/ai/models/provider'

/** Adds Kalka AI on its default model, and leaves who does what as it is. */
export function addKalkaAI(): AIModelProfile {
  const modelID = providerDefinition(KALKA_AI_PROVIDER_ID)?.defaultModel ?? ''
  const model = curatedModel(KALKA_AI_PROVIDER_ID, modelID)
  return saveModelProfileDraft({
    ...createModelProfileDraft(),
    profileId: null,
    sourceConnectionId: null,
    name: model ? `Kalka AI, ${model.name}` : 'Kalka AI',
    providerID: KALKA_AI_PROVIDER_ID,
    modelID,
    customModelID: '',
    customBaseURL: '',
    capabilities: ['tools', 'vision']
  })
}

/**
 * Make Kalka AI the Design model: the model it already has, or a new one on Kalka AI's default
 * model. Nothing to paste: the Cloud workspace's AI credits pay for it.
 */
export function useKalkaAIForDesign(): AIModelProfile {
  const existing = designModelProfiles().find(
    ({ connectionId }) => modelConnection(connectionId)?.providerID === KALKA_AI_PROVIDER_ID
  )
  const profile = existing ?? addKalkaAI()
  setModelRoleAssignment('design', profile.id)
  return profile
}
