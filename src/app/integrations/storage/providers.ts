import { credentialRef } from '@/app/settings/credentials/reference'

import { createS3StorageAdapter } from './s3/adapter'
import type {
  StorageAdapter,
  StorageProvider,
  StorageProviderID,
  StorageSettingsSource
} from './types'

/** Every service documents can be kept in. Ids are saved in settings and in documents. */
export const storageProviders: readonly StorageProvider[] = [
  {
    id: 's3-compatible',
    label: 'S3 storage',
    description: 'AWS S3, Backblaze B2, Cloudflare R2, MinIO, and compatible storage',
    preferenceFields: [
      { id: 'endpoint', kind: 'url', required: true },
      { id: 'bucket', kind: 'text', required: true },
      { id: 'region', kind: 'text' }
    ],
    credentialFields: [
      { id: 'access-key-id', required: true },
      { id: 'secret-access-key', required: true }
    ],
    createAdapter: createS3StorageAdapter
  }
]

export function storageProvider(id: StorageProviderID): StorageProvider {
  const provider = storageProviders.find((known) => known.id === id)
  if (!provider) throw new Error(`Unknown storage provider: ${id}`)
  return provider
}

/**
 * Opens a service with these settings. Secrets are read when a request needs them, never here,
 * and only the ones the service declares: an adapter cannot reach another integration's keys.
 */
export function connectToProvider(
  provider: StorageProvider,
  { preferences, credentials, profileId }: StorageSettingsSource
): StorageAdapter {
  return provider.createAdapter({
    preferences,
    async resolveCredential(field) {
      if (!provider.credentialFields.some(({ id }) => id === field)) {
        throw new Error(`Unknown credential field for ${provider.id}: ${field}`)
      }
      return credentials.resolve(credentialRef(provider.id, field, profileId))
    }
  })
}
