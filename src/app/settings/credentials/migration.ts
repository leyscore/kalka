import { AI_PROVIDERS, type AIProviderID } from '@kalka/core/constants'

import { appCredentialStore } from './app'
import { credentialKey, credentialRef } from './reference'
import {
  browserCredentialStorage,
  LEGACY_KEYS,
  LEGACY_PROVIDER_KEY,
  legacyProviderNames
} from './storage'
import type { CredentialRef, CredentialStore } from './types'

const MIGRATED = { name: 'kalka:credential-migration', version: '1' } as const

export const PEXELS_CREDENTIAL = credentialRef('pexels', 'api-key')
export const UNSPLASH_CREDENTIAL = credentialRef('unsplash', 'access-key')

/** Where an AI provider's key is kept. Agents sign in by themselves, so they have none. */
export function providerCredentialRef(provider: AIProviderID, profileId?: string): CredentialRef {
  if (provider.startsWith('acp:')) throw new Error('ACP agents do not use API-key credentials')
  return credentialRef(provider === 'harness:pi' ? 'harness-pi' : provider, 'api-key', profileId)
}

function isMigrated(storage: Storage): boolean {
  return storage.getItem(MIGRATED.name) === MIGRATED.version
}

/** Every place a plain-text key can be, the oldest first, with where it belongs now. */
function legacyPlaces(storage: Storage): [name: string, reference: CredentialRef][] {
  const names = new Set(legacyProviderNames(storage))
  return [
    [LEGACY_KEYS.openrouter, providerCredentialRef('openrouter')],
    [LEGACY_KEYS.pexels, PEXELS_CREDENTIAL],
    [LEGACY_KEYS.unsplash, UNSPLASH_CREDENTIAL],
    ...AI_PROVIDERS.filter(({ id }) => names.has(id)).map(({ id }): [string, CredentialRef] => [
      LEGACY_PROVIDER_KEY + id,
      providerCredentialRef(id)
    ])
  ]
}

/** Whether a secret still waits, as plain text, to be moved where it belongs. */
export function hasLegacyCredential(
  reference: CredentialRef,
  storage = browserCredentialStorage()
): boolean {
  if (!storage || isMigrated(storage)) return false
  const wanted = credentialKey(reference)
  return legacyPlaces(storage).some(
    ([name, place]) => credentialKey(place) === wanted && storage.getItem(name)?.trim()
  )
}

/**
 * Moves plain-text keys into `store`, where a key saved since then wins. Each one is erased only
 * once the store gives a key back in its place. Answers whether all of them were moved.
 */
export async function migrateLegacyCredentials(
  storage: Storage,
  store: CredentialStore
): Promise<boolean> {
  if (isMigrated(storage)) return true
  if ((await store.availability()) !== 'available') return false

  for (const [name, reference] of legacyPlaces(storage)) {
    const secret = storage.getItem(name)?.trim()
    if (!secret) continue
    if ((await store.read(reference)) === null) {
      await store.write(reference, secret)
      if ((await store.read(reference)) === null) return false
    }
    storage.removeItem(name)
  }
  storage.setItem(MIGRATED.name, MIGRATED.version)
  return true
}

const underWay = new WeakMap<Storage, Promise<boolean>>()
let latest: Promise<unknown> = Promise.resolve()

/**
 * Moves this browser's plain-text keys, if any. Callers that arrive meanwhile share the same
 * move, and moves out of different places take turns, as they fill the same store.
 */
export async function initializeCredentialMigration(
  storage = browserCredentialStorage()
): Promise<boolean> {
  if (!storage) return true
  const started = underWay.get(storage)
  if (started) return started

  const move = Promise.allSettled([latest])
    .then(() => migrateLegacyCredentials(storage, appCredentialStore))
    .finally(() => underWay.delete(storage))
  latest = move
  underWay.set(storage, move)
  return move
}
