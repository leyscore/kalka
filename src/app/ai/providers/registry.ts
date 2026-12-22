import { createDeepSeek } from '@ai-sdk/deepseek'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'

import type { AIProviderID } from '@kalka/core/constants'

import { isAgentProviderID } from '@/app/ai/models/provider'
import {
  compatibleBaseURL,
  createAnthropicCompatibleAdapter,
  createOpenAICompatibleAdapter,
  requestedModelID
} from '@/app/ai/providers/compatible'
import { kalkaAIAdapter } from '@/app/ai/providers/kalka/adapter'
import type { ModelConfig, ModelProviderAdapter } from '@/app/ai/providers/types'

type DirectProviderID = Exclude<AIProviderID, `acp:${string}` | `harness:${string}`>

const openRouter: ModelProviderAdapter = {
  create(config, { fetch }) {
    const provider = createOpenRouter({
      apiKey: config.apiKey,
      fetch,
      // How OpenRouter names the app in the person's activity.
      headers: {
        'HTTP-Referer': 'https://github.com/leyscore/kalka',
        'X-OpenRouter-Title': 'Kalka'
      }
    })
    return provider(requestedModelID(config))
  }
}

const enteredAddress = ({ customBaseURL }: ModelConfig) => compatibleBaseURL(customBaseURL)

const ADAPTERS: Record<DirectProviderID, ModelProviderAdapter> = {
  kalka: kalkaAIAdapter,
  openrouter: openRouter,
  anthropic: createAnthropicCompatibleAdapter(),
  openai: createOpenAICompatibleAdapter(),
  google: {
    create: ({ apiKey, modelID }, { fetch }) => createGoogleGenerativeAI({ apiKey, fetch })(modelID)
  },
  deepseek: {
    create: ({ apiKey, modelID }, { fetch }) => createDeepSeek({ apiKey, fetch })(modelID)
  },
  zai: createAnthropicCompatibleAdapter({ baseURL: 'https://api.z.ai/api/anthropic' }),
  minimax: createOpenAICompatibleAdapter({ baseURL: 'https://api.minimax.io/v1', api: 'chat' }),
  'openai-compatible': createOpenAICompatibleAdapter({
    baseURL: enteredAddress,
    api: 'as-configured'
  }),
  'anthropic-compatible': createAnthropicCompatibleAdapter({ baseURL: enteredAddress })
}

function isDirect(providerID: AIProviderID): providerID is DirectProviderID {
  return !isAgentProviderID(providerID)
}

/** How the app calls a provider's models itself; agents are talked to instead. */
export function modelProviderAdapter(providerID: AIProviderID): ModelProviderAdapter {
  if (!isDirect(providerID)) {
    throw new Error('ACP providers and Harness agents do not use direct API models')
  }
  return ADAPTERS[providerID]
}
