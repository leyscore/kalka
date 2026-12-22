import { generateText } from 'ai'

import { isAPIKeyOptional } from '@kalka/core/constants'

import { isInsufficientCreditError, mentions, providerErrorStatus } from '@/app/ai/chat/failure'
import { createLanguageModel, resolveLanguageModelID, type ModelConfig } from '@/app/ai/chat/model'
import { isTauri } from '@/app/tauri/env'

export type ProviderConnectionTestFailureReason =
  | 'missing-api-key'
  | 'missing-base-url'
  | 'missing-model'
  | 'invalid-base-url'
  | 'auth'
  | 'insufficient-credit'
  | 'model-not-found'
  | 'api-type'
  | 'browser-network'
  | 'network'
  | 'unknown'

export type ProviderConnectionTestResult =
  | { ok: true }
  | { ok: false; reason: ProviderConnectionTestFailureReason }

/** A local server may load the model into memory on the first request. */
const TEST_TIMEOUT_MS = 60_000

function addressProblem(address: string): ProviderConnectionTestFailureReason | null {
  if (!address) return 'missing-base-url'
  const reachable = URL.canParse(address) && /^https?:$/.test(new URL(address).protocol)
  return reachable ? null : 'invalid-base-url'
}

/** What is missing from a connection before a request is worth sending. */
function configProblem(config: ModelConfig): ProviderConnectionTestFailureReason | null {
  const { providerID } = config
  if (!config.apiKey.trim() && !isAPIKeyOptional(providerID)) return 'missing-api-key'
  if (providerID === 'openai-compatible' || providerID === 'anthropic-compatible') {
    const problem = addressProblem(config.customBaseURL.trim())
    if (problem) return problem
  }
  return resolveLanguageModelID(config).trim() ? null : 'missing-model'
}

/** What the server refused, from its status and, for a malformed request, its words. */
function refusal(status: number | null, text: string): ProviderConnectionTestFailureReason | null {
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

function describedProblem(text: string): ProviderConnectionTestFailureReason {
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

function requestProblem(error: unknown): ProviderConnectionTestFailureReason {
  if (isInsufficientCreditError(error)) return 'insufficient-credit'
  const words = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  const text = words.toLowerCase()
  return refusal(providerErrorStatus(error), text) ?? describedProblem(text)
}

/** Asks the model for one token, to tell a connection that works from one to fix. */
export async function testProviderConnection(
  config: ModelConfig
): Promise<ProviderConnectionTestResult> {
  const problem = configProblem(config)
  if (problem) return { ok: false, reason: problem }
  try {
    await generateText({
      model: createLanguageModel(config),
      prompt: 'Reply with OK.',
      maxOutputTokens: 1,
      abortSignal: AbortSignal.timeout(TEST_TIMEOUT_MS)
    })
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: requestProblem(error) }
  }
}
