import { createOpenRouter } from '@openrouter/ai-sdk-provider'

import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { withoutCredentials } from '@/app/ai/providers/keyless'
import type { ModelProviderAdapter } from '@/app/ai/providers/types'

/** The relay answers with OpenRouter's API; the SDK still wants a key to send, which we drop. */
const UNUSED_KEY = 'kalka-cloud'

/**
 * Kalka AI asks the Cloud's relay, which pays OpenRouter and takes the request's price from the
 * workspace's AI credits. The Cloud knows the person by its session cookie and the app's header.
 */
export const kalkaAIAdapter: ModelProviderAdapter = {
  create(config, runtime) {
    const cloud = kalkaCloudAI.value
    if (!cloud) {
      throw new Error('Kalka AI works in the app Kalka Cloud serves, once you are signed in.')
    }
    const provider = createOpenRouter({
      apiKey: UNUSED_KEY,
      baseURL: `${cloud.origin}/api/cloud/workspaces/${cloud.workspaceId}/ai`,
      fetch: withoutCredentials(runtime.fetch, {
        headers: { 'X-Kalka-App': '1' },
        credentials: 'same-origin'
      })
    })
    // The price comes back with the reply, so the Cloud charges without asking OpenRouter again.
    return provider(config.modelID, { usage: { include: true } })
  }
}
