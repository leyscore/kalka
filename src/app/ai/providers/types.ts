import type { LanguageModel } from 'ai'

import type { AIProviderID } from '@kalka/core/constants'

import type { AIModelConnection, AIModelProfile } from '@/app/ai/models/types'
import type { FetchFunction } from '@/app/http/types'

/** A model to call: where it is, which one, and the key that opens it. */
export type ModelConfig = Pick<AIModelConnection, 'customBaseURL' | 'customAPIType'> &
  Pick<AIModelProfile, 'modelID' | 'customModelID'> & {
    providerID: AIProviderID
    apiKey: string
  }

/** How one provider's models are created with its SDK. */
export interface ModelProviderAdapter {
  create(config: ModelConfig, runtime: { fetch?: FetchFunction }): LanguageModel
}
