import { ref } from 'vue'

import { setPexelsAPIKey, setUnsplashAccessKey } from '@kalka/core/tools'

import { appCredentialServices } from './app'
import {
  hasLegacyCredential,
  initializeCredentialMigration,
  PEXELS_CREDENTIAL,
  UNSPLASH_CREDENTIAL
} from './migration'
import { setAppCredentialPersistence } from './persistence'
import type { CredentialRef, CredentialStatus } from './types'

const { manager, resolver } = appCredentialServices

/** Counts the moves between kept and forgotten keys, for whoever holds on to a key's status. */
export const credentialPersistenceRevision = ref(0)

/** A stock photo library: whether its key is there, and how the photo tools get at it. */
function photoLibrary(reference: CredentialRef, connect: typeof setPexelsAPIKey) {
  const status = ref<CredentialStatus>('missing')

  async function findStatus(): Promise<CredentialStatus> {
    const found = await manager.status(reference)
    return found === 'missing' && hasLegacyCredential(reference) ? 'configured' : found
  }

  async function findKey(): Promise<string | null> {
    await initializeCredentialMigration()
    return resolver.resolve(reference)
  }

  function show(found: CredentialStatus): void {
    status.value = found
    connect(found === 'configured' ? findKey : null)
  }

  return {
    status,
    findStatus,
    show,
    /** Saves the key, or forgets it when it is empty. */
    setKey: async (entered: string): Promise<void> => {
      // First, or a plain-text key would come back after the person cleared it.
      await initializeCredentialMigration()
      const key = entered.trim()
      await (key ? manager.set(reference, key) : manager.clear(reference))
      show(await findStatus())
    }
  }
}

const pexels = photoLibrary(PEXELS_CREDENTIAL, setPexelsAPIKey)
const unsplash = photoLibrary(UNSPLASH_CREDENTIAL, setUnsplashAccessKey)

export const pexelsKeyStatus = pexels.status
export const unsplashKeyStatus = unsplash.status
export const setPexelsKey = pexels.setKey
export const setUnsplashKey = unsplash.setKey

export async function refreshMediaCredentials(): Promise<void> {
  const libraries = [pexels, unsplash]
  const found = await Promise.all(libraries.map((library) => library.findStatus()))
  for (const [index, library] of libraries.entries()) library.show(found[index])
}

/** Keeps keys between visits, or only for this one. */
export async function setRememberCredentials(remembered: boolean): Promise<void> {
  await initializeCredentialMigration()
  await setAppCredentialPersistence(remembered)
  await refreshMediaCredentials()
  credentialPersistenceRevision.value += 1
}
