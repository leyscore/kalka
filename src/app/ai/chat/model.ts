import type { LanguageModel } from 'ai'

import type { AIProviderID } from '@kalka/core/constants'

import { modelProviderAdapter } from '@/app/ai/providers/registry'
import type { ModelConfig } from '@/app/ai/providers/types'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

export type { ModelConfig } from '@/app/ai/providers/types'

/** The providers whose model you may type yourself rather than pick from a list. */
const TYPED_MODEL_PROVIDERS: ReadonlySet<AIProviderID> = new Set([
  'openrouter',
  'openai-compatible',
  'anthropic-compatible'
])

export function resolveLanguageModelID({
  providerID,
  modelID,
  customModelID
}: Pick<ModelConfig, 'providerID' | 'modelID' | 'customModelID'>): string {
  const typed = TYPED_MODEL_PROVIDERS.has(providerID) && customModelID.trim()
  return typed || modelID
}

/**
 * How long a model may stay silent before its request is dropped. A local model can take
 * minutes to read a long prompt before it writes anything, so this is generous.
 */
const MODEL_IDLE_TIMEOUT_MS = 300_000

// Replies stream through the desktop bridge as the model writes them, with no limit on their
// total length; only a server that stops answering ends one.
const desktopFetch = createTauriFetch({ stream: true, timeoutMs: MODEL_IDLE_TIMEOUT_MS })

export function createLanguageModel(config: ModelConfig): LanguageModel {
  const fetch = isTauri() ? desktopFetch : undefined
  return modelProviderAdapter(config.providerID).create(config, { fetch })
}
