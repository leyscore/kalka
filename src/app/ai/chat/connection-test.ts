import { generateText } from 'ai'

import { isAPIKeyOptional } from '@kalka/core/constants'

import { isInsufficientCreditError, mentions, providerErrorStatus } from '@/app/ai/chat/failure'
import { createLanguageModel, resolveLanguageModelID, type ModelConfig } from '@/app/ai/chat/model'
import { isTauri } from '@/app/tauri/env'

/** What is wrong with what was typed, before anything is asked. */
type EntryProblem = `missing-${'api-key' | 'base-url' | 'model'}` | 'invalid-base-url'
/** Why the provider said no. */
type Refusal = 'auth' | 'insufficient-credit' | 'model-not-found' | 'api-type'
/** Why the provider was not heard at all. */
type Silence = 'network' | 'browser-network' | 'unknown'

export type ProviderConnectionTestFailureReason = EntryProblem | Refusal | Silence

export type ProviderConnectionTestResult =
  | { ok: true }
  | { ok: false; reason: ProviderConnectionTestFailureReason }

/** A local server may load the model into memory on the first request. */
const TEST_TIMEOUT_MS = 60_000

function addressProblem(address: string): EntryProblem | null {
  if (!address) return 'missing-base-url'
  const reachable = URL.canParse(address) && /^https?:$/.test(new URL(address).protocol)
  return reachable ? null : 'invalid-base-url'
}

/** What is missing from a connection before a request is worth sending. */
function configProblem(config: ModelConfig): EntryProblem | null {
  const { providerID } = config
  if (!config.apiKey.trim() && !isAPIKeyOptional(providerID)) return 'missing-api-key'
  if (providerID === 'openai-compatible' || providerID === 'anthropic-compatible') {
    const problem = addressProblem(config.customBaseURL.trim())
    if (problem) return problem
  }
  return resolveLanguageModelID(config).trim() ? null : 'missing-model'
}

/** What the server refused, from its status and, for a malformed request, its words. */
function refusal(status: number | null, text: string): Refusal | null {
  switch (status) {
    case 401:
    case 403:
      return 'auth'
    case 404:
      return 'model-not-found'
    case 400:
    case 405:
      if (text.includes('model')) return 'model-not-found'
      return mentions(text, ['responses', 'chat', 'endpoint']) ? 'api-type' : null
    default:
      return null
  }
}

function describedProblem(text: string): Refusal | Silence {
  if (mentions(text, ['api key', 'authentication', 'unauthorized'])) return 'auth'
  if (text.includes('model') && mentions(text, ['not found', 'does not exist'])) {
    return 'model-not-found'
  }
  // How browsers word a request they blocked or could not send, often for lack of CORS.
  if (mentions(text, ['failed to fetch', 'networkerror', 'load failed'])) {
    return isTauri() ? 'network' : 'browser-network'
  }
  return mentions(text, ['connection', 'network', 'timeout']) ? 'network' : 'unknown'
}

function requestProblem(error: unknown): Refusal | Silence {
  if (isInsufficientCreditError(error)) return 'insufficient-credit'
  const words = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  const text = words.toLowerCase()
  return refusal(providerErrorStatus(error), text) ?? describedProblem(text)
}

/** Asks the model for one token, the least that proves the whole way there works. */
async function tryModel(config: ModelConfig): Promise<Refusal | Silence | null> {
  try {
    const abortSignal = AbortSignal.timeout(TEST_TIMEOUT_MS)
    const model = createLanguageModel(config)
    await generateText({ model, abortSignal, maxOutputTokens: 1, prompt: 'Reply with OK.' })
    return null
  } catch (error) {
    return requestProblem(error)
  }
}

/** Tells a connection that works from one to fix, and what to fix. */
export async function testProviderConnection(
  config: ModelConfig
): Promise<ProviderConnectionTestResult> {
  const reason = configProblem(config) ?? (await tryModel(config))
  return reason ? { ok: false, reason } : { ok: true }
}
