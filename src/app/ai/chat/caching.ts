import type { AIProviderID } from '@kalka/core/constants'

import { usesOpenRouterAPI } from './reasoning'

const CACHE_CONTROL = { type: 'ephemeral' } as const

/** Claude as OpenRouter names it; `~` marks its names for the latest version of a model. */
const CLAUDE_ON_OPENROUTER = /^~?anthropic\//

/** Whether a request asks for its start to be cached, which only Claude needs asking. */
export function cachesOnRequest(providerID: AIProviderID, modelID: string): boolean {
  if (usesOpenRouterAPI(providerID)) return CLAUDE_ON_OPENROUTER.test(modelID)
  return providerID === 'anthropic' || providerID === 'anthropic-compatible'
}

/**
 * What a call sends so that the next one reads the conversation from the provider's cache, at a
 * fraction of its price. Each AI SDK provider reads only the options under its own name, and
 * says nothing of the others. OpenRouter also gets the conversation's id, without which it may
 * send the next call to another host, where nothing is cached.
 */
export function cachingCallSettings(
  providerID: AIProviderID,
  modelID: string,
  conversation: string
) {
  const cache = cachesOnRequest(providerID, modelID) && { cacheControl: CACHE_CONTROL }
  if (usesOpenRouterAPI(providerID)) return { openrouter: { session_id: conversation, ...cache } }
  return cache ? { anthropic: cache } : undefined
}
