import { useLocalStorage } from '@vueuse/core'

import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'

import { connectToProvider, storageProvider } from './providers'
import type { StorageAdapter, StorageProviderID } from './types'

type Preferences = Record<string, string>

/** The service the team's workspace is in. */
export const activeStorageProviderID = useLocalStorage<StorageProviderID>(
  'kalka:storage:provider',
  's3-compatible'
)

const saved = useLocalStorage<Record<StorageProviderID, Preferences>>(
  'kalka:storage:preferences',
  {}
)

export function readStoragePreferences(id: StorageProviderID): Readonly<Preferences> {
  return { ...saved.value[id] }
}

export function writeStoragePreference(id: StorageProviderID, field: string, value: string): void {
  if (!storageProvider(id).preferenceFields.some((known) => known.id === field)) {
    throw new Error(`Unknown preference field for ${id}: ${field}`)
  }
  saved.value = { ...saved.value, [id]: { ...saved.value[id], [field]: value.trim() } }
}

export function storagePreferencesComplete(id: StorageProviderID): boolean {
  const preferences: Partial<Preferences> = readStoragePreferences(id)
  return storageProvider(id).preferenceFields.every(
    (field) => !field.required || Boolean(preferences[field.id]?.trim())
  )
}

export function storageCredentialRefs(id: StorageProviderID): CredentialRef[] {
  return storageProvider(id).credentialFields.map((field) => credentialRef(id, field.id))
}

/** Whether each secret is saved, by the field it fills. */
export async function storageCredentialStatuses(
  id: StorageProviderID
): Promise<Record<string, CredentialStatus>> {
  const { manager } = appCredentialServices
  const statuses: Record<string, CredentialStatus> = {}
  await Promise.all(
    storageCredentialRefs(id).map(async (reference) => {
      statuses[reference.field] = await manager.status(reference)
    })
  )
  return statuses
}

/** Whether everything the service requires has been filled in. */
export async function isStorageConfigured(id: StorageProviderID): Promise<boolean> {
  if (!storagePreferencesComplete(id)) return false
  const statuses = await storageCredentialStatuses(id)
  return storageProvider(id).credentialFields.every(
    (field) => !field.required || statuses[field.id] === 'configured'
  )
}

/** Opens a service with the settings saved for it. */
export function connectStorage(id: StorageProviderID): StorageAdapter {
  return connectToProvider(storageProvider(id), {
    preferences: readStoragePreferences(id),
    credentials: appCredentialServices.resolver
  })
}
