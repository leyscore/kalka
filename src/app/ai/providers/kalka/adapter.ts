import { createOpenRouter } from '@openrouter/ai-sdk-provider'

import type { ModelProviderAdapter } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

import { kalkaCloudAI } from './availability'

/** The relay answers with OpenRouter's API; the SDK still wants a key to send, which we drop. */
const UNUSED_KEY = 'kalka-cloud'
const CREDENTIAL_HEADERS = ['authorization', 'x-api-key']

/**
 * Kalka AI asks the Cloud's relay, which pays OpenRouter and takes the request's price from the
 * workspace's AI credits. The Cloud knows the person by its session cookie and the app's header.
 */
function cloudFetch(fetch: FetchFunction | undefined): FetchFunction {
  return (input, init) => {
    const headers = new Headers(init?.headers)
    for (const name of CREDENTIAL_HEADERS) headers.delete(name)
    headers.set('X-Kalka-App', '1')
    return (fetch ?? globalThis.fetch)(input, { ...init, headers, credentials: 'same-origin' })
  }
}

export const kalkaAIAdapter: ModelProviderAdapter = {
  create(config, runtime) {
    const cloud = kalkaCloudAI.value
    if (!cloud) {
      throw new Error('Kalka AI works in the app Kalka Cloud serves, once you are signed in.')
    }
    const provider = createOpenRouter({
      apiKey: UNUSED_KEY,
      baseURL: `${cloud.origin}/api/cloud/workspaces/${cloud.workspaceId}/ai`,
      fetch: cloudFetch(runtime.fetch)
    })
    // The price comes back with the reply, so the Cloud charges without asking OpenRouter again.
    return provider(config.modelID, { usage: { include: true } })
  }
}
