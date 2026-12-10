import type { LanguageModel } from 'ai'

import type { AIProviderID } from '@kalka/core/constants'

import type { FetchFunction } from '@/app/http/types'

export type ModelConfig = {
  providerID: AIProviderID
  apiKey: string
  modelID: string
  customModelID: string
  customBaseURL: string
  customAPIType: 'completions' | 'responses'
  /**
   * The access token of a provider sign-in that stands in for an API key and is renewed as it
   * expires. Without it, a sign-in stored in `apiKey` is used as it is.
   */
  accessToken?: () => Promise<string>
}

export type ModelProviderRuntime = {
  fetch?: FetchFunction
}

export interface ModelProviderAdapter {
  create(config: ModelConfig, runtime: ModelProviderRuntime): LanguageModel
}
