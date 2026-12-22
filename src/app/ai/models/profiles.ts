import { isMatch } from 'es-toolkit/compat'

import { DEFAULT_AI_PROVIDER, HARNESS_PROVIDER_ID } from '@kalka/core/constants'

import { isAgentProviderID, providerDefinition } from '@/app/ai/models/provider'
import { DEFAULT_MAX_OUTPUT_TOKENS, outputTokensInRange } from '@/app/ai/models/shape'
import {
  aiModelSettings,
  isDesignModelProfile,
  modelConnection,
  modelProfile,
  resolveAIModelRole,
  TASK_ROLES
} from '@/app/ai/models/store'
import type { AIModelConnection, AIModelProfile, AIModelProfileDraft } from '@/app/ai/models/types'

/** Adding, changing and removing the models you set up. */

type Endpoint = Pick<AIModelConnection, 'providerID' | 'customBaseURL' | 'customAPIType'>

const DEFAULT_ENDPOINT: Endpoint = {
  providerID: DEFAULT_AI_PROVIDER,
  customBaseURL: '',
  customAPIType: 'completions'
}

/** Where a draft says its model is. Two connections to the same place are one. */
function endpoint({ providerID, customBaseURL, customAPIType }: AIModelProfileDraft): Endpoint {
  return { providerID, customAPIType, customBaseURL: customBaseURL.trim() }
}

/** The connection a draft can share, its own first, so a key is entered once per provider. */
export function findModelConnectionForDraft(draft: AIModelProfileDraft): AIModelConnection | null {
  const there = aiModelSettings.value.connections.filter((connection) =>
    isMatch(connection, endpoint(draft))
  )
  return there.find(({ id }) => id === draft.sourceConnectionId) ?? there.at(0) ?? null
}

function addConnection(draft: AIModelProfileDraft): AIModelConnection {
  const id = `connection-${crypto.randomUUID()}`
  const connection = { ...endpoint(draft), id, credentialProfileId: id }
  aiModelSettings.value.connections.push(connection)
  return connection
}

/** What a new model starts with, wherever it runs. */
const NEW_MODEL = {
  profileId: null,
  name: '',
  customModelID: '',
  capabilities: ['tools'],
  thinkingLevel: 'default',
  harnessPermissionMode: 'allow-edits',
  maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS
} satisfies Partial<AIModelProfileDraft>

/** A new model, at a provider already in use or else the default one. */
function blankDraft(connection: AIModelConnection | undefined): AIModelProfileDraft {
  const { providerID, customBaseURL, customAPIType } = connection ?? DEFAULT_ENDPOINT
  return {
    ...NEW_MODEL,
    capabilities: [...NEW_MODEL.capabilities],
    sourceConnectionId: connection?.id ?? null,
    providerID,
    customBaseURL,
    customAPIType,
    modelID: providerDefinition(providerID)?.defaultModel ?? ''
  }
}

/**
 * A model to edit: the saved one, or a new one at the provider the Design model uses. Nothing
 * changes until {@link saveModelProfileDraft}.
 */
export function createModelProfileDraft(profileId?: string): AIModelProfileDraft {
  const saved = profileId ? modelProfile(profileId) : null
  const connection = saved && modelConnection(saved.connectionId)
  if (!saved || !connection) {
    const design = resolveAIModelRole('design')?.connection
    return blankDraft(design ?? aiModelSettings.value.connections.at(0))
  }
  const { id, connectionId: _connection, ...profile } = saved
  const blank = blankDraft(connection)
  return {
    ...blank,
    ...profile,
    profileId: id,
    harnessPermissionMode: saved.harnessPermissionMode ?? blank.harnessPermissionMode,
    capabilities: [...saved.capabilities]
  }
}

function checkDraft(draft: AIModelProfileDraft): void {
  if (!draft.name.trim()) throw new Error('Model name is required')
  // Agents choose their own model, and Pi falls back to its own default model.
  const named = draft.customModelID.trim() || draft.modelID.trim()
  if (!named && !isAgentProviderID(draft.providerID)) throw new Error('Model ID is required')
  const designs = draft.profileId === aiModelSettings.value.assignments.design
  if (designs && !draft.capabilities.includes('tools')) {
    throw new Error('The Design model must support tools')
  }
}

/** Vision follows the Design model once that one reads images, and leaves a model that stopped. */
function followVision({ id, capabilities }: AIModelProfile): void {
  const { assignments } = aiModelSettings.value
  const seesImages = capabilities.includes('vision')
  if (seesImages && assignments.vision === null && assignments.design === id) {
    assignments.vision = 'design'
  }
  if (!seesImages && assignments.vision === id) assignments.vision = null
}

/** Adds the model, or replaces the one the draft was made from. */
export function saveModelProfileDraft(draft: AIModelProfileDraft): AIModelProfile {
  checkDraft(draft)
  const { providerID } = draft
  const connection = findModelConnectionForDraft(draft) ?? addConnection(draft)
  const profile: AIModelProfile = {
    id: draft.profileId ?? `model-${crypto.randomUUID()}`,
    name: draft.name.trim(),
    connectionId: connection.id,
    modelID: draft.modelID.trim() || providerDefinition(providerID)?.defaultModel || '',
    customModelID: draft.customModelID.trim(),
    maxOutputTokens: outputTokensInRange(draft.maxOutputTokens),
    thinkingLevel: draft.thinkingLevel,
    harnessPermissionMode:
      providerID === HARNESS_PROVIDER_ID ? draft.harnessPermissionMode : undefined,
    capabilities: [...new Set(draft.capabilities)]
  }
  const { models } = aiModelSettings.value
  const index = models.findIndex(({ id }) => id === profile.id)
  if (index === -1) models.push(profile)
  else models[index] = profile
  followVision(profile)
  return profile
}

export function modelConnectionUsageCount(connectionId: string): number {
  return aiModelSettings.value.models.filter((model) => model.connectionId === connectionId).length
}

/** The model that would take over Design from `profileId`. */
function nextDesignModel(profileId: string): AIModelProfile | undefined {
  return aiModelSettings.value.models.find(
    (profile) => profile.id !== profileId && isDesignModelProfile(profile)
  )
}

/** Whether a model can go: one always stays, and Design always has a model that can draw. */
export function canRemoveModelProfile(profileId: string): boolean {
  const { models, assignments } = aiModelSettings.value
  if (models.length <= 1 || !modelProfile(profileId)) return false
  return assignments.design !== profileId || nextDesignModel(profileId) !== undefined
}

/** Removes a model, the roles it had, and its connection once no other model uses it. */
export function removeModelProfile(profileId: string): void {
  const removed = modelProfile(profileId)
  if (!removed || !canRemoveModelProfile(profileId)) return
  const settings = aiModelSettings.value
  const { assignments } = settings
  const successor = assignments.design === profileId ? nextDesignModel(profileId) : undefined
  settings.models = settings.models.filter(({ id }) => id !== profileId)
  if (successor) {
    assignments.design = successor.id
    const blind = !successor.capabilities.includes('vision')
    if (assignments.vision === 'design' && blind) assignments.vision = null
  }
  for (const role of TASK_ROLES) {
    if (assignments[role] === profileId) assignments[role] = null
  }
  if (modelConnectionUsageCount(removed.connectionId) === 0) {
    settings.connections = settings.connections.filter(({ id }) => id !== removed.connectionId)
  }
}
