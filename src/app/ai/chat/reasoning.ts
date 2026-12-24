import type { LanguageModelCallOptions } from 'ai'

import type { AIProviderID } from '@kalka/core/constants'

import type { ThinkingLevel } from '@/app/ai/models/types'

/** The part of a call that sets how hard the model thinks. */
type Thinking = Pick<LanguageModelCallOptions, 'reasoning'> & {
  providerOptions?: { openrouter: { reasoning: { effort: string } } }
}

/** OpenRouter's own provider ignores the standard level; Kalka AI relays OpenRouter's API. */
const OPENROUTER_API: ReadonlySet<AIProviderID> = new Set(['openrouter', 'kalka'])

/**
 * What a call asks of the model's thinking. AI SDK providers map the standard `reasoning` level
 * to their own options; one that ignores it gets the equivalent provider option.
 */
export function reasoningCallSettings(providerID: AIProviderID, level: ThinkingLevel): Thinking {
  if (level === 'default') return {}
  const effort = level === 'off' ? 'none' : level
  return OPENROUTER_API.has(providerID)
    ? { providerOptions: { openrouter: { reasoning: { effort } } } }
    : { reasoning: effort }
}
