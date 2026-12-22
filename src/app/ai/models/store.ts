import { ref, watch } from 'vue'

import { isACPProviderID, isAgentProviderID } from '@/app/ai/models/provider'
import { legacyAIModelSettings, parseAIModelSettings, servesRole } from '@/app/ai/models/saved'
import { readAIModelSettingsStorage, writeAIModelSettingsStorage } from '@/app/ai/models/storage'
import type {
  AIModelConnection,
  AIModelProfile,
  AIModelProfileId,
  AIModelRole,
  AIModelRoleAssignment,
  AIModelSettings,
  OptionalAIModelRole,
  ResolvedAIModelRole
} from '@/app/ai/models/types'

/** The models you set up, how each is reached, and which one takes which role. */
export const aiModelSettings = ref<AIModelSettings>(
  parseAIModelSettings(readAIModelSettingsStorage()) ?? legacyAIModelSettings()
)

watch(aiModelSettings, writeAIModelSettingsStorage, { deep: true })

export function modelProfile(profileId: string): AIModelProfile | null {
  return aiModelSettings.value.models.find(({ id }) => id === profileId) ?? null
}

export function modelConnection(connectionId: string): AIModelConnection | null {
  return aiModelSettings.value.connections.find(({ id }) => id === connectionId) ?? null
}

/** Drawing takes tools: a model that only writes cannot be the Design model. */
export function isDesignModelProfile(profile: AIModelProfile): boolean {
  return profile.capabilities.includes('tools')
}

export function designModelProfiles(): AIModelProfile[] {
  return aiModelSettings.value.models.filter(isDesignModelProfile)
}

function providerOf(profile: AIModelProfile | null) {
  return profile ? modelConnection(profile.connectionId)?.providerID : undefined
}

export function isAgentModelProfile(profile: AIModelProfile | null): boolean {
  const providerID = providerOf(profile)
  return providerID !== undefined && isAgentProviderID(providerID)
}

export function isACPModelProfile(profile: AIModelProfile | null): boolean {
  const providerID = providerOf(profile)
  return providerID !== undefined && isACPProviderID(providerID)
}

/** The model a role was given, following Design when the role shares its model. */
function assignedProfile(assignment: AIModelRoleAssignment): AIModelProfile | null {
  if (assignment === null) return null
  return modelProfile(
    assignment === 'design' ? aiModelSettings.value.assignments.design : assignment
  )
}

/** Who answers in a role: its model and how to reach it, or null while it has none that can. */
export function resolveAIModelRole(role: AIModelRole): ResolvedAIModelRole | null {
  return resolved(role, assignedProfile(aiModelSettings.value.assignments[role]))
}

/** One model by itself, to draw with as an added agent does; null when it is gone or cannot. */
export function resolveTeamModel(profileId: string): ResolvedAIModelRole | null {
  const profile = modelProfile(profileId)
  return canTake('team', profile) ? resolved('team', profile) : null
}

function resolved(role: AIModelRole, profile: AIModelProfile | null): ResolvedAIModelRole | null {
  if (!profile) return null
  if (role === 'design' && !isDesignModelProfile(profile)) return null
  if (role === 'vision' && !profile.capabilities.includes('vision')) return null
  const connection = modelConnection(profile.connectionId)
  return connection && { requestedRole: role, profile, connection }
}

/** The roles besides Design, in the order Settings lists them. */
export const TASK_ROLES: readonly OptionalAIModelRole[] = ['team', 'review', 'fast', 'vision']

function canTake(role: OptionalAIModelRole, profile: AIModelProfile | null): boolean {
  if (!profile) return false
  const providerID = providerOf(profile)
  return providerID === undefined
    ? role !== 'vision' || profile.capabilities.includes('vision')
    : servesRole(role, providerID, profile)
}

/**
 * Changes the Design model. A task role is left without a model when the design model could not
 * take it, an agent for instance. Once the design model can, the role follows it again, so one
 * model covers everything without assigning each task by hand. A role the previous design model
 * could serve was cleared on purpose and stays cleared.
 */
function assignDesign(profileId: string): void {
  const { assignments } = aiModelSettings.value
  const next = modelProfile(profileId)
  if (!next || !isDesignModelProfile(next)) return
  const previous = modelProfile(assignments.design)
  assignments.design = next.id
  for (const role of TASK_ROLES) {
    const unserved = assignments[role] === null && !canTake(role, previous)
    if (unserved && canTake(role, next)) assignments[role] = 'design'
  }
}

export function setModelRoleAssignment(role: 'design', assignment: AIModelProfileId): void
export function setModelRoleAssignment(
  role: OptionalAIModelRole,
  assignment: AIModelRoleAssignment
): void
/** Gives a role a model; one that cannot take it leaves the role as it is. */
export function setModelRoleAssignment(role: AIModelRole, assignment: AIModelRoleAssignment): void {
  if (role === 'design') {
    if (assignment !== null) assignDesign(assignment)
  } else if (assignment === null || canTake(role, assignedProfile(assignment))) {
    aiModelSettings.value.assignments[role] = assignment
  }
}

export function replaceAIModelSettings(settings: AIModelSettings): void {
  aiModelSettings.value = structuredClone(settings)
}

/** The settings as they are now, apart from the live ones. */
export function modelSettingsSnapshot(): AIModelSettings {
  const { connections, models, assignments } = aiModelSettings.value
  return {
    version: 1,
    connections: connections.map((connection) => ({ ...connection })),
    models: models.map((model) => ({ ...model, capabilities: [...model.capabilities] })),
    assignments: { ...assignments }
  }
}
