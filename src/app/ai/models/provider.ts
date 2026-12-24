import {
  AI_PROVIDERS,
  HARNESS_PROVIDER_ID,
  isAPIKeyOptional,
  type AIProviderID,
  type ModelOption
} from '@kalka/core/constants'

import type { AIModelCapability } from '@/app/ai/models/types'
import type { CredentialStatus } from '@/app/settings/credentials/types'

/** Kalka's own description of a provider; agents have none, they bring their models. */
export function providerDefinition(providerID: string | undefined) {
  return AI_PROVIDERS.find(({ id }) => id === providerID)
}

/** The model Kalka recommends under this ID at a provider, when it does. */
export function curatedModel(providerID: string, modelID: string): ModelOption | undefined {
  return providerDefinition(providerID)?.models.find(({ id }) => id === modelID)
}

/** What a recommended model can do, or null for one only its provider knows. */
export function curatedCapabilities(
  providerID: string,
  modelID: string
): AIModelCapability[] | null {
  const capabilities = curatedModel(providerID, modelID)?.capabilities
  return capabilities ? [...new Set(capabilities)] : null
}

/** A coding agent installed on this computer, with a sign-in and a model of its own. */
export function isACPProviderID(providerID: string): providerID is `acp:${string}` {
  return providerID.startsWith('acp:')
}

/** An agent rather than a model: it draws, but takes no other role. */
export function isAgentProviderID(providerID: string): boolean {
  return providerID === HARNESS_PROVIDER_ID || isACPProviderID(providerID)
}

export function isKnownProviderID(value: unknown): value is AIProviderID {
  if (typeof value !== 'string') return false
  return isACPProviderID(value) || providerDefinition(value) !== undefined
}

/** A compatible provider reaches the server at its address, so a connection without one is not set up. */
export function needsServerAddress(connection: {
  providerID: AIProviderID
  customBaseURL: string
}): boolean {
  const { providerID, customBaseURL } = connection
  if (customBaseURL) return false
  return providerID === 'openai-compatible' || providerID === 'anthropic-compatible'
}

/**
 * A server of the person's own is asked without a key when none is saved, and when this computer
 * has nowhere to keep one. A locked store may hold a key, so that one has to be opened first.
 */
export function hasKeyItNeeds(
  providerID: AIProviderID,
  status: CredentialStatus | undefined
): boolean {
  if (status === 'configured') return true
  return isAPIKeyOptional(providerID) && status !== 'locked'
}
