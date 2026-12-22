import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import { DEFAULT_AI_MODEL, DEFAULT_AI_PROVIDER, type AIProviderID } from '@kalka/core/constants'

import {
  curatedCapabilities,
  curatedModel,
  isAgentProviderID,
  isKnownProviderID,
  providerDefinition
} from '@/app/ai/models/provider'
import { readLegacyAIModelStorage } from '@/app/ai/models/storage'
import {
  AI_MODEL_CAPABILITIES,
  THINKING_LEVELS,
  type AIModelAssignments,
  type AIModelCapability,
  type AIModelConnection,
  type AIModelProfile,
  type AIModelProfileId,
  type AIModelRoleAssignment,
  type AIModelSettings,
  type OptionalAIModelRole,
  type ThinkingLevel
} from '@/app/ai/models/types'

/**
 * Model settings as this computer keeps them. They may come from an earlier version, or hold
 * entries that no longer make sense; what can be understood is kept and the rest left out.
 */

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

const SavedConnection = v.object({
  id: Text,
  providerID: v.custom<AIProviderID>(isKnownProviderID),
  customBaseURL: TextOrEmpty,
  customAPIType: v.fallback(v.picklist(['completions', 'responses']), 'completions'),
  credentialProfileId: Text
})

const SavedCapabilities = v.pipe(
  v.array(v.unknown()),
  v.transform((saved) => uniq(saved.filter((entry) => v.is(Capability, entry))))
)

const SavedProfile = v.object({
  id: v.custom<AIModelProfileId>((id) => typeof id === 'string' && id.startsWith('model-')),
  name: v.fallback(v.string(), 'Model'),
  connectionId: v.string(),
  modelID: TextOrEmpty,
  customModelID: TextOrEmpty,
  maxOutputTokens: OutputTokens,
  thinkingLevel: v.optional(v.unknown()),
  /** Before thinking levels: Pi's own level, and an effort typed for the provider. */
  harnessThinkingLevel: v.optional(v.unknown()),
  reasoningEffort: v.optional(v.unknown()),
  capabilities: v.fallback(SavedCapabilities, (): AIModelCapability[] => ['tools'])
})

const SavedSettings = v.object({
  version: v.literal(1),
  connections: v.fallback(v.array(v.unknown()), () => []),
  models: v.fallback(v.array(v.unknown()), () => []),
  assignments: v.fallback(v.record(v.string(), v.unknown()), () => ({}))
})

/** The efforts providers had a word for that is not one of the levels. */
const EFFORT_LEVELS = new Map<string, ThinkingLevel>([
  ['none', 'off'],
  ['max', 'xhigh']
])

function thinkingLevelOf(saved: v.InferOutput<typeof SavedProfile>): ThinkingLevel {
  const { thinkingLevel, harnessThinkingLevel, reasoningEffort } = saved
  const typed = typeof reasoningEffort === 'string' ? reasoningEffort.trim().toLowerCase() : ''
  const candidates = [thinkingLevel, harnessThinkingLevel, EFFORT_LEVELS.get(typed) ?? typed]
  return candidates.find((candidate) => v.is(Level, candidate)) ?? 'default'
}

/** The entries of a saved list that hold together. */
function readEach<Output>(entries: unknown[], schema: v.GenericSchema<unknown, Output>): Output[] {
  return entries.flatMap((entry) => {
    const read = v.safeParse(schema, entry)
    return read.success ? [read.output] : []
  })
}

function readProfile(
  saved: v.InferOutput<typeof SavedProfile>,
  { providerID }: AIModelConnection
): AIModelProfile {
  const { harnessThinkingLevel: _harness, reasoningEffort: _effort, ...profile } = saved
  // What Kalka knows of a recommended model is newer than what was saved with it.
  const known = saved.customModelID ? null : curatedCapabilities(providerID, saved.modelID)
  return {
    ...profile,
    thinkingLevel: thinkingLevelOf(saved),
    capabilities: known ?? saved.capabilities
  }
}

/**
 * Whether a model can take a role besides Design: agents cannot, Vision needs images, and an
 * added agent needs the drawing tools.
 */
export function servesRole(
  role: OptionalAIModelRole,
  providerID: AIProviderID,
  { capabilities }: Pick<AIModelProfile, 'capabilities'>
): boolean {
  if (isAgentProviderID(providerID)) return false
  if (role === 'team') return capabilities.includes('tools')
  return role !== 'vision' || capabilities.includes('vision')
}

function readAssignments(
  saved: Record<string, unknown>,
  models: AIModelProfile[],
  connections: Map<string, AIModelConnection>
): AIModelAssignments {
  const find = (id: unknown) => models.find((profile) => profile.id === id)
  const design = find(saved.design) ?? models[0]
  const read = (role: OptionalAIModelRole): AIModelRoleAssignment => {
    const assigned = role === 'team' ? (saved.team ?? 'design') : saved[role]
    const profile = assigned === 'design' ? design : find(assigned)
    const provider = profile && connections.get(profile.connectionId)?.providerID
    if (!provider || !servesRole(role, provider, profile)) return null
    return assigned === 'design' ? 'design' : profile.id
  }
  return {
    design: design.id,
    team: read('team'),
    review: read('review'),
    fast: read('fast'),
    vision: read('vision')
  }
}

/** Reads saved settings, bringing fields from earlier versions up to date; null without a model. */
export function parseAIModelSettings(value: unknown): AIModelSettings | null {
  const saved = v.safeParse(SavedSettings, value)
  if (!saved.success) return null
  const connections = readEach(saved.output.connections, SavedConnection)
  const byId = new Map(connections.map((connection) => [connection.id, connection]))
  const models = readEach(saved.output.models, SavedProfile).flatMap((profile) => {
    const connection = byId.get(profile.connectionId)
    return connection ? [readProfile(profile, connection)] : []
  })
  if (models.length === 0) return null
  const assignments = readAssignments(saved.output.assignments, models, byId)
  return { version: 1, connections, models, assignments }
}

/** The one model earlier versions knew, saved a field at a time, or the default model. */
export function legacyAIModelSettings(): AIModelSettings {
  const savedProvider = readLegacyAIModelStorage('ai-provider')
  const providerID = isKnownProviderID(savedProvider) ? savedProvider : DEFAULT_AI_PROVIDER
  const modelID =
    readLegacyAIModelStorage('ai-model') ??
    providerDefinition(providerID)?.defaultModel ??
    DEFAULT_AI_MODEL
  const customModelID = readLegacyAIModelStorage('ai-custom-model') ?? ''
  const shownID = customModelID || modelID
  const known = customModelID ? null : curatedCapabilities(providerID, modelID)
  const responses = readLegacyAIModelStorage('ai-api-type') === 'responses'
  const savedTokens = Number(readLegacyAIModelStorage('ai-max-output-tokens'))
  const connection: AIModelConnection = {
    id: 'connection-default',
    providerID,
    customBaseURL: readLegacyAIModelStorage('ai-base-url') ?? '',
    customAPIType: responses ? 'responses' : 'completions',
    credentialProfileId: 'default'
  }
  const profile: AIModelProfile = {
    id: 'model-default',
    name: curatedModel(providerID, shownID)?.name || shownID || 'Design model',
    connectionId: connection.id,
    modelID,
    customModelID,
    maxOutputTokens: Number.isFinite(savedTokens) ? savedTokens : DEFAULT_MAX_OUTPUT_TOKENS,
    thinkingLevel: 'default',
    capabilities: known ?? ['tools']
  }
  return {
    version: 1,
    connections: [connection],
    models: [profile],
    assignments: {
      design: profile.id,
      team: 'design',
      review: 'design',
      fast: 'design',
      vision: known?.includes('vision') ? 'design' : null
    }
  }
}
