import type { LanguageModel } from 'ai'
import { ref } from 'vue'

import { HARNESS_PROVIDER_ID, isAPIKeyOptional } from '@kalka/core/constants'

import { isACPProviderID } from '@/app/ai/models/provider'
import { modelConnection, resolveAIModelRole, resolveTeamModel } from '@/app/ai/models/store'
import type { AIModelConnection, AIModelRole, ResolvedAIModelRole } from '@/app/ai/models/types'
import { appCredentialServices } from '@/app/settings/credentials/app'
import {
  initializeCredentialMigration,
  providerCredentialRef
} from '@/app/settings/credentials/migration'
import {
  CredentialStoreError,
  type CredentialRef,
  type CredentialStatus
} from '@/app/settings/credentials/types'

/** A model the app calls itself, with its key. */
export type DirectAIModelRuntime = {
  kind: 'direct'
  role: ResolvedAIModelRole
  model: LanguageModel
}

/** An agent the app talks to instead: a coding agent over ACP, or Pi. */
export type AgentRuntime = { kind: 'acp' | 'harness'; role: ResolvedAIModelRole }

export type AIModelRuntime = DirectAIModelRuntime | AgentRuntime

export function modelConnectionCredentialRef(connection: AIModelConnection): CredentialRef {
  return providerCredentialRef(connection.providerID, connection.credentialProfileId)
}

/** Where a connection's key is kept; coding agents sign in on their own and have none. */
function keyOf(connectionId: string): CredentialRef | null {
  const connection = modelConnection(connectionId)
  if (!connection || isACPProviderID(connection.providerID)) return null
  return modelConnectionCredentialRef(connection)
}

export async function modelConnectionCredentialStatus(
  connectionId: string
): Promise<CredentialStatus> {
  const key = keyOf(connectionId)
  return key ? appCredentialServices.manager.status(key) : 'missing'
}

/**
 * Keys live in the credential store, which is not reactive. Reading this counter makes a view
 * follow them.
 */
export const modelCredentialRevision = ref(0)

/** Saves a connection's key, or clears it when `value` is blank. */
export async function setModelConnectionAPIKey(connectionId: string, value: string): Promise<void> {
  const key = keyOf(connectionId)
  if (!key) return
  const { manager } = appCredentialServices
  const secret = value.trim()
  try {
    await (secret ? manager.set(key, secret) : manager.clear(key))
  } finally {
    modelCredentialRevision.value++
  }
}

async function savedAPIKey(connectionId: string): Promise<string | null> {
  await initializeCredentialMigration()
  const key = keyOf(connectionId)
  return key && appCredentialServices.resolver.resolve(key)
}

/** The key a connection is asked with. Only a provider that needs one fails without a store. */
export async function resolveModelConnectionAPIKey(connectionId: string): Promise<string | null> {
  try {
    return await savedAPIKey(connectionId)
  } catch (error) {
    const providerID = modelConnection(connectionId)?.providerID
    const noStore = error instanceof CredentialStoreError && error.code === 'unavailable'
    if (noStore && providerID && isAPIKeyOptional(providerID)) return null
    throw error
  }
}

function agentRuntime(role: ResolvedAIModelRole): AgentRuntime | null {
  const { providerID } = role.connection
  if (providerID === HARNESS_PROVIDER_ID) return { kind: 'harness', role }
  return isACPProviderID(providerID) ? { kind: 'acp', role } : null
}

/** What answers in a role, ready to be asked; null while the role has no model that can. */
export async function createAIModelRuntime(role: AIModelRole): Promise<AIModelRuntime | null> {
  const resolved = resolveAIModelRole(role)
  if (!resolved) return null
  const agent = agentRuntime(resolved)
  if (agent && role !== 'design') {
    throw new Error('Agents can only be assigned to the Design role')
  }
  if (agent) return agent
  return directRuntime(role, resolved)
}

/** One model by itself, for an agent that was given its own; null when it is gone or cannot draw. */
export async function createProfileRuntime(
  profileId: string
): Promise<DirectAIModelRuntime | null> {
  const resolved = resolveTeamModel(profileId)
  return resolved && directRuntime('team', resolved)
}

async function directRuntime(
  role: AIModelRole,
  resolved: ResolvedAIModelRole
): Promise<DirectAIModelRuntime> {
  const { connection, profile } = resolved
  const { providerID, customBaseURL, customAPIType } = connection
  const apiKey = await resolveModelConnectionAPIKey(connection.id)
  if (!apiKey && !isAPIKeyOptional(providerID)) {
    throw new Error(`Credential is unavailable for the ${role} model role`)
  }
  // Provider SDKs load with the first model the app talks to.
  const { createLanguageModel } = await import('@/app/ai/chat/model')
  const model = createLanguageModel({
    providerID,
    apiKey: apiKey ?? '',
    modelID: profile.modelID,
    customModelID: profile.customModelID,
    customBaseURL,
    customAPIType
  })
  return { kind: 'direct', role: resolved, model }
}
