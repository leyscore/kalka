import { isEqual } from 'es-toolkit'
import { computed, ref, watch } from 'vue'

import {
  HARNESS_PROVIDER_ID,
  IS_TAURI,
  isAPIKeyOptional,
  KALKA_AI_PROVIDER_ID,
  type AIProviderID
} from '@kalka/core/constants'

import {
  designModelConnection,
  designModelProfile,
  designProviderID,
  modelConnectionCredentialRef,
  modelCredentialRevision,
  needsServerAddress
} from '@/app/ai/models'
import { isACPProviderID } from '@/app/ai/models/provider'
import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import { appCredentialServices } from '@/app/settings/credentials/app'
import {
  credentialPersistenceRevision,
  refreshMediaCredentials
} from '@/app/settings/credentials/media'
import { hasLegacyCredential } from '@/app/settings/credentials/migration'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'

/**
 * What the chat knows of the Design model without loading it: who answers, whether its key is
 * there, and whether it can be asked at all.
 */

/** Whether the Design connection has its key. Only that is read here, never the key itself. */
export const apiKeyStatus = ref<CredentialStatus>('missing')

export const isACPProvider = computed(() => isACPProviderID(designProviderID.value))
export const isHarnessProvider = computed(() => designProviderID.value === HARNESS_PROVIDER_ID)
export const isAgentProvider = computed(() => isACPProvider.value || isHarnessProvider.value)

/**
 * A server of the person's own is asked without a key when none is saved, and when this computer
 * has nowhere to keep one. A locked store may hold a key, so that one has to be opened first.
 */
function hasKeyItNeeds(providerID: AIProviderID, status: CredentialStatus): boolean {
  if (status === 'configured') return true
  return isAPIKeyOptional(providerID) && status !== 'locked'
}

/** Whether a message can be sent: an agent, an offered Kalka AI, or a model with what it needs. */
export const isConfigured = computed(() => {
  // Agents run on this computer with their own sign-in, so they need no key.
  if (isAgentProvider.value) return IS_TAURI
  const providerID = designProviderID.value
  // Kalka AI needs no key, only a Cloud workspace that offers it.
  if (providerID === KALKA_AI_PROVIDER_ID) return kalkaCloudAI.value !== null
  const connection = designModelConnection.value
  return (
    hasKeyItNeeds(providerID, apiKeyStatus.value) && !(connection && needsServerAddress(connection))
  )
})

function designCredential(): CredentialRef | null {
  const connection = designModelConnection.value
  if (!connection || isACPProviderID(connection.providerID)) return null
  return modelConnectionCredentialRef(connection)
}

async function credentialStatus(reference: CredentialRef): Promise<CredentialStatus> {
  try {
    const status = await appCredentialServices.manager.status(reference)
    return status === 'missing' && hasLegacyCredential(reference) ? 'configured' : status
  } catch {
    // A key the store cannot read is reported rather than rejecting startup.
    console.warn('[Chat] Could not read whether the model key is saved')
    return 'unavailable'
  }
}

export async function refreshAIProviderStatus(): Promise<void> {
  const reference = designCredential()
  const status = reference ? await credentialStatus(reference) : 'missing'
  // Another connection may have been chosen meanwhile, whose status this is not.
  if (isEqual(designCredential(), reference)) apiKeyStatus.value = status
}

/** Which keys there are, once known. Starting up reads no key, and moves none to a new place. */
export const credentialsReady = lookForKeys()

async function lookForKeys(): Promise<void> {
  await Promise.all([refreshAIProviderStatus(), refreshMediaCredentials()])
}

/** Keeps the key's status and the chat's transport in step with the Design model's settings. */
export function registerAIChatEffects(markTransportDirty: () => void) {
  const connectionId = () => designModelConnection.value?.id
  // A key saved in Settings, or moved between this session and the computer's store.
  const credentials = [connectionId, credentialPersistenceRevision, modelCredentialRevision]
  watch(credentials, () => void refreshAIProviderStatus())
  const model = (['modelID', 'customModelID', 'maxOutputTokens'] as const).map(
    (field) => () => designModelProfile.value?.[field]
  )
  const server = (['customBaseURL', 'customAPIType'] as const).map(
    (field) => () => designModelConnection.value?.[field]
  )
  watch([...credentials, ...model, ...server], () => markTransportDirty())
}
