import { AI_PROVIDERS } from '@kalka/core/constants'

import type {
  AIModelConnection,
  AIModelProfile,
  AIModelProfileId,
  AIModelSettings
} from '@/app/ai/models/types'

import {
  isOnboardingAccess,
  isOnboardingAgent,
  ONBOARDING_SERVER_PROVIDER,
  type OnboardingAccess,
  type OnboardingPlan,
  type PlannedModel,
  type PlannedRole
} from './plan'

const OUTPUT_TOKENS = 16_384
/** Kalka starts out with one model that leads nowhere, for its settings to have a design model. */
const EMPTY_PROFILE: AIModelProfileId = 'model-default'

/** What a server needs besides a key: where it is, and which of its models to use. */
export interface OnboardingConnectionDetails {
  customBaseURL: string
  customModelID: string
}

export interface ApplyOnboardingInput {
  settings: AIModelSettings
  plan: OnboardingPlan
  details: Partial<Record<OnboardingAccess, OnboardingConnectionDetails>>
  createId: () => string
}

export interface ApplyOnboardingResult {
  settings: AIModelSettings
  /** The connection each way in ended up with, under which its key is to be stored. */
  connectionIds: Partial<Record<OnboardingAccess, string>>
}

function findOrAdd<T>(items: T[], matches: (item: T) => boolean, create: () => T): T {
  const found = items.find(matches)
  if (found) return found
  const created = create()
  items.push(created)
  return created
}

const runs = (profile: AIModelProfile) => profile.customModelID || profile.modelID

function connectionOf(settings: AIModelSettings, profile: AIModelProfile) {
  return settings.connections.find(({ id }) => id === profile.connectionId)
}

/** The model of a fresh install, as long as nobody filled it in. */
function findEmptyProfile(settings: AIModelSettings): AIModelProfile | undefined {
  return settings.models.find((profile) => {
    const connection = connectionOf(settings, profile)
    return (
      profile.id === EMPTY_PROFILE &&
      !runs(profile) &&
      connection?.providerID === ONBOARDING_SERVER_PROVIDER &&
      !connection.customBaseURL
    )
  })
}

/** Nothing was ever set up: the settings are those of a fresh install. */
export function isUnconfiguredModelSettings(settings: AIModelSettings): boolean {
  return settings.models.length === 1 && findEmptyProfile(settings) !== undefined
}

/** Once no role uses it, the empty model of a fresh install only clutters the list. */
function dropEmptyProfile(settings: AIModelSettings): void {
  const empty = findEmptyProfile(settings)
  if (!empty || Object.values(settings.assignments).includes(empty.id)) return
  settings.models = settings.models.filter((profile) => profile !== empty)
  if (settings.models.some(({ connectionId }) => connectionId === empty.connectionId)) return
  settings.connections = settings.connections.filter(({ id }) => id !== empty.connectionId)
}

/** Unsets the roles whose model cannot do them, which the settings would refuse to save. */
function unsetImpossibleRoles(settings: AIModelSettings): void {
  const { assignments, models } = settings
  for (const role of ['team', 'review', 'fast', 'vision'] as const) {
    const assigned = assignments[role] === 'design' ? assignments.design : assignments[role]
    const profile = models.find(({ id }) => id === assigned)
    if (!profile) continue
    const connection = connectionOf(settings, profile)
    const possible =
      connection &&
      !isOnboardingAgent(connection.providerID) &&
      (role !== 'vision' || profile.capabilities.includes('vision'))
    if (!possible) assignments[role] = null
  }
}

/**
 * Writes a plan into a copy of the settings. Connections and models that already do what the plan
 * needs are used as they are, so applying it twice adds nothing, and the rest is left alone.
 */
export function applyOnboardingPlan(input: ApplyOnboardingInput): ApplyOnboardingResult {
  const { plan, details, createId } = input
  const settings = structuredClone(input.settings)
  const connectionIds: ApplyOnboardingResult['connectionIds'] = {}

  function connect(providerID: OnboardingAccess): AIModelConnection {
    const customBaseURL = details[providerID]?.customBaseURL.trim() ?? ''
    const connection = findOrAdd<AIModelConnection>(
      settings.connections,
      (entry) => entry.providerID === providerID && entry.customBaseURL === customBaseURL,
      () => {
        const id = `connection-${createId()}`
        return {
          id,
          providerID,
          customBaseURL,
          customAPIType: 'completions',
          credentialProfileId: id
        }
      }
    )
    connectionIds[providerID] = connection.id
    return connection
  }

  function addModel(model: PlannedModel): AIModelProfileId | null {
    const { providerID, modelID, profileId, capabilities } = model
    if (profileId) return settings.models.find(({ id }) => id === profileId)?.id ?? null
    if (!isOnboardingAccess(providerID)) return null

    const connectionId = connect(providerID).id
    const customModelID = details[providerID]?.customModelID.trim() ?? ''
    const catalog = AI_PROVIDERS.find(({ id }) => id === providerID)?.models
    return findOrAdd<AIModelProfile>(
      settings.models,
      (profile) =>
        profile.connectionId === connectionId &&
        runs(profile) === (customModelID || modelID) &&
        // One that was told it cannot see, say, is not the model the plan counts on.
        capabilities.every((capability) => profile.capabilities.includes(capability)),
      () => ({
        id: `model-${createId()}`,
        name: customModelID || model.name,
        connectionId,
        modelID,
        customModelID,
        maxOutputTokens:
          catalog?.find(({ id }) => id === modelID)?.recommendedMaxOutputTokens ?? OUTPUT_TOKENS,
        thinkingLevel: 'default',
        capabilities: [...capabilities]
      })
    ).id
  }

  const assign = (choice: PlannedRole) =>
    choice === null || choice === 'design' ? choice : addModel(choice)
  const design = plan.design && addModel(plan.design)
  settings.assignments = {
    design: design ?? settings.assignments.design,
    team: settings.assignments.team ?? 'design',
    vision: assign(plan.vision),
    review: assign(plan.review),
    fast: assign(plan.fast)
  }
  unsetImpossibleRoles(settings)
  dropEmptyProfile(settings)
  return { settings, connectionIds }
}
