import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import type { AIProviderID } from '@kalka/core/constants'

import { isKnownProviderID } from '@/app/ai/models/provider'

/**
 * A model you set up and the connection it uses, as this computer keeps them. The types the app
 * works with come from here, so what is read and what is used cannot drift apart.
 */

/** What a model can do beyond writing: call the drawing tools, and read images. */
export const AI_MODEL_CAPABILITIES = ['tools', 'vision'] as const

/** `default` leaves the effort to the provider; the rest follow the AI SDK reasoning levels. */
export const THINKING_LEVELS = [
  'default',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh'
] as const

/** What Pi may do without asking. */
export const HARNESS_PERMISSION_MODES = ['allow-reads', 'allow-edits', 'allow-all'] as const

export const DEFAULT_MAX_OUTPUT_TOKENS = 16_384
const FEWEST_OUTPUT_TOKENS = 1024
const MOST_OUTPUT_TOKENS = 128_000

const Text = v.pipe(v.string(), v.minLength(1))
const TextOrEmpty = v.fallback(v.string(), '')
const Level = v.picklist(THINKING_LEVELS)
const Capability = v.picklist(AI_MODEL_CAPABILITIES)

const OutputTokens = v.fallback(
  v.pipe(
    v.number(),
    v.finite(),
    v.transform(Math.round),
    v.toMinValue(FEWEST_OUTPUT_TOKENS),
    v.toMaxValue(MOST_OUTPUT_TOKENS)
  ),
  DEFAULT_MAX_OUTPUT_TOKENS
)

/** A reply length every provider accepts, or the default for what is not a number. */
export function outputTokensInRange(value: unknown): number {
  return v.parse(OutputTokens, value)
}

/** How to reach a provider. Models of the same provider share one, and with it one key. */
export const Connection = v.object({
  id: Text,
  providerID: v.custom<AIProviderID>(isKnownProviderID),
  /** The server's address, for a compatible provider. */
  customBaseURL: TextOrEmpty,
  customAPIType: v.fallback(v.picklist(['completions', 'responses']), 'completions'),
  /** Names the key in the credential store; the key itself is never here. */
  credentialProfileId: Text
})

/** The efforts providers had a word for that is not one of the levels. */
const EFFORT_LEVELS = new Map<unknown, unknown>([
  ['none', 'off'],
  ['max', 'xhigh']
])

const Capabilities = v.pipe(
  v.array(v.unknown()),
  v.transform((saved) => uniq(saved.filter((entry) => v.is(Capability, entry))))
)

/** A model you set up. */
export const Profile = v.pipe(
  v.object({
    id: v.custom<`model-${string}`>((id) => typeof id === 'string' && id.startsWith('model-')),
    name: v.fallback(v.string(), 'Model'),
    connectionId: v.string(),
    /** Picked from the provider's list, unless one is typed in `customModelID`. */
    modelID: TextOrEmpty,
    customModelID: TextOrEmpty,
    maxOutputTokens: OutputTokens,
    /** Only for Pi. */
    harnessPermissionMode: v.fallback(v.optional(v.picklist(HARNESS_PERMISSION_MODES)), undefined),
    capabilities: v.fallback(Capabilities, () => ['tools' as const]),
    thinkingLevel: v.fallback(v.optional(Level), undefined),
    /** Before thinking levels: Pi's own level, and an effort typed for the provider. */
    harnessThinkingLevel: v.fallback(v.optional(Level), undefined),
    reasoningEffort: v.fallback(
      v.optional(
        v.pipe(
          v.string(),
          v.trim(),
          v.toLowerCase(),
          v.transform((effort) => EFFORT_LEVELS.get(effort) ?? effort),
          Level
        )
      ),
      undefined
    )
  }),
  v.transform(({ thinkingLevel, harnessThinkingLevel, reasoningEffort, ...profile }) => ({
    ...profile,
    thinkingLevel: thinkingLevel ?? harnessThinkingLevel ?? reasoningEffort ?? 'default'
  }))
)
