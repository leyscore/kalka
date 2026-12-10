import { createDeepSeek } from '@ai-sdk/deepseek'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { wrapLanguageModel } from 'ai'

import type { AIProviderID } from '@kalka/core/constants'

import { parseChatGPTSession } from '@/app/ai/providers/chatgpt/oauth'
import { chatGPTMiddleware, createChatGPTFetch } from '@/app/ai/providers/chatgpt/request'
import {
  compatibleBaseURL,
  createAnthropicCompatibleAdapter,
  createOpenAICompatibleAdapter
} from '@/app/ai/providers/compatible'
import type { ModelProviderAdapter } from '@/app/ai/providers/types'

type DirectProviderID = Exclude<AIProviderID, `acp:${string}` | `harness:${string}`>

const openAIKeyAdapter = createOpenAICompatibleAdapter()

/** OpenAI with an API key, or with a ChatGPT sign-in that spends the person's plan. */
const openAIAdapter: ModelProviderAdapter = {
  create(config, runtime) {
    const session = parseChatGPTSession(config.apiKey)
    if (!session) return openAIKeyAdapter.create(config, runtime)
    const accessToken = config.accessToken ?? (() => Promise.resolve(session.accessToken))
    const provider = createOpenAI({
      // The request carries the session's access token instead.
      apiKey: 'chatgpt-session',
      fetch: createChatGPTFetch(accessToken, runtime.fetch)
    })
    return wrapLanguageModel({
      model: provider.responses(config.modelID),
      middleware: chatGPTMiddleware
    })
  }
}

const MODEL_PROVIDER_ADAPTERS = {
  openrouter: {
    create(config, runtime) {
      const provider = createOpenRouter({
        apiKey: config.apiKey,
        fetch: runtime.fetch,
        headers: {
          'X-OpenRouter-Title': 'Kalka',
          'HTTP-Referer': 'https://github.com/leyscore/kalka'
        }
      })
      return provider(config.customModelID.trim() || config.modelID)
    }
  },
  anthropic: createAnthropicCompatibleAdapter(),
  openai: openAIAdapter,
  google: {
    create(config, runtime) {
      return createGoogleGenerativeAI({ apiKey: config.apiKey, fetch: runtime.fetch })(
        config.modelID
      )
    }
  },
  deepseek: {
    create(config, runtime) {
      return createDeepSeek({ apiKey: config.apiKey, fetch: runtime.fetch })(config.modelID)
    }
  },
  zai: createAnthropicCompatibleAdapter({ baseURL: 'https://api.z.ai/api/anthropic' }),
  minimax: createOpenAICompatibleAdapter({ baseURL: 'https://api.minimax.io/v1', mode: 'chat' }),
  'openai-compatible': createOpenAICompatibleAdapter({
    baseURL: (config) => compatibleBaseURL(config.customBaseURL),
    mode: 'configurable'
  }),
  'anthropic-compatible': createAnthropicCompatibleAdapter({
    baseURL: (config) => compatibleBaseURL(config.customBaseURL)
  })
} satisfies Record<DirectProviderID, ModelProviderAdapter>

function isDirectProviderID(providerID: AIProviderID): providerID is DirectProviderID {
  return !providerID.startsWith('acp:') && providerID !== 'harness:pi'
}

export function modelProviderAdapter(providerID: AIProviderID): ModelProviderAdapter {
  if (!isDirectProviderID(providerID)) {
    throw new Error('ACP providers and Harness agents do not use direct API models')
  }
  return MODEL_PROVIDER_ADAPTERS[providerID]
}
