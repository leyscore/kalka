import type { LanguageModelCallOptions } from 'ai'

import type { AIProviderID } from '@kalka/core/constants'

import type { ThinkingLevel } from '@/app/ai/models/types'

type JSONValue = null | boolean | number | string | JSONValue[] | { [key: string]: JSONValue }

/** Options a provider reads under its own name. */
export type AIProviderOptions = Record<string, { [key: string]: JSONValue }>

export type ReasoningCallSettings = {
  reasoning?: LanguageModelCallOptions['reasoning']
  providerOptions?: AIProviderOptions
}

/** OpenRouter's own provider ignores the standard level; Kalka AI relays OpenRouter's API. */
const OPENROUTER_API: ReadonlySet<AIProviderID> = new Set(['openrouter', 'kalka'])

/**
 * What a call asks of the model's thinking. AI SDK providers map the standard `reasoning` level
 * to their own options; one that ignores it gets the equivalent provider option.
 */
export function reasoningCallSettings(
  providerID: AIProviderID,
  level: ThinkingLevel
): ReasoningCallSettings {
  if (level === 'default') return {}
  const effort = level === 'off' ? 'none' : level
  return OPENROUTER_API.has(providerID)
    ? { providerOptions: { openrouter: { reasoning: { effort } } } }
    : { reasoning: effort }
}
