import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'

import { IS_TAURI } from '@kalka/core/constants'

import { withoutCredentials } from '@/app/ai/providers/keyless'
import type { ModelConfig, ModelProviderAdapter } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

/** A server that speaks another provider's API: always at one address, or where you said. */
interface CompatibleServer {
  baseURL?: string | ((config: ModelConfig) => string)
}

interface OpenAICompatibleServer extends CompatibleServer {
  /** Which of OpenAI's two APIs it speaks, when it is not the one the SDK would choose. */
  api?: 'chat' | 'as-configured'
}

/**
 * The API root of a compatible server. A bare server address, such as LM Studio's
 * `http://localhost:1234`, gets the `/v1` path these servers serve their API under; any other
 * path is kept as entered, without a trailing slash.
 */
export function compatibleBaseURL(baseURL: string): string {
  const address = baseURL.trim()
  if (!URL.canParse(address)) return address
  const { origin, pathname, search, hash } = new URL(address)
  const bare = pathname === '/' && !search && !hash
  return bare ? `${origin}/v1` : address.replace(/\/+$/, '')
}

/** What both SDKs are given. A server on your own machine or network may need no key. */
function serverOptions(
  { baseURL }: CompatibleServer,
  config: ModelConfig,
  fetch: FetchFunction | undefined
) {
  return {
    apiKey: config.apiKey,
    baseURL: typeof baseURL === 'function' ? baseURL(config) : baseURL,
    fetch: config.apiKey.trim() ? fetch : withoutCredentials(fetch)
  }
}

/** The model's ID as typed, or else as picked from the list. */
export function requestedModelID({ customModelID, modelID }: ModelConfig): string {
  return customModelID.trim() || modelID
}

export function createOpenAICompatibleAdapter(
  server: OpenAICompatibleServer = {}
): ModelProviderAdapter {
  return {
    create(config, { fetch }) {
      const provider = createOpenAI(serverOptions(server, config, fetch))
      const modelID = requestedModelID(config)
      if (!server.api) return provider(modelID)
      const responses = server.api === 'as-configured' && config.customAPIType === 'responses'
      return responses ? provider.responses(modelID) : provider.chat(modelID)
    }
  }
}

export function createAnthropicCompatibleAdapter(
  server: CompatibleServer = {}
): ModelProviderAdapter {
  return {
    create(config, { fetch }) {
      const provider = createAnthropic({
        ...serverOptions(server, config, fetch),
        // Anthropic omits CORS headers unless the caller opts in, so browser requests fail with
        // an opaque "failed to fetch". The desktop app's requests are not subject to CORS.
        headers: IS_TAURI ? undefined : { 'anthropic-dangerous-direct-browser-access': 'true' }
      })
      return provider(requestedModelID(config))
    }
  }
}
