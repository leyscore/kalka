import { appCredentialServices } from '@/app/settings/credentials/app'
import type { CredentialRef } from '@/app/settings/credentials/types'

import { connectToProvider, storageProvider } from '../providers'
import type { StorageProviderID } from '../types'

/**
 * Tries a storage service with what the form holds, before any of it is saved. Secrets the form
 * leaves alone are read from the credential store by the service, never handed to the form.
 */
export function testStorageDraft(
  providerID: StorageProviderID,
  preferences: Record<string, string>,
  credentials: Record<string, string>,
  cleared: string[]
) {
  const provider = storageProvider(providerID)
  const secrets = new Set(provider.credentialFields.map(({ id }) => id))

  async function resolve(reference: CredentialRef): Promise<string | null> {
    const { integrationId, profileId, field } = reference
    const own = integrationId === providerID && profileId === 'default' && secrets.has(field)
    if (!own) throw new Error('Unexpected storage credential reference')
    if (cleared.includes(field)) return null
    return credentials[field]?.trim() || appCredentialServices.resolver.resolve(reference)
  }

  return connectToProvider(provider, { preferences, credentials: { resolve } }).testConnection()
}
