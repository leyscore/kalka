import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'

import { VECTORIZER_IDS, type VectorizerID } from './services'

const keyRef = (id: VectorizerID): CredentialRef => credentialRef(`vectorize-${id}`, 'api-key')

export const VECTORIZER_KEY_REFS: readonly CredentialRef[] = VECTORIZER_IDS.map(keyRef)

/** Each service's key, in the credential store. */
export const vectorizerKeys = {
  read: (id: VectorizerID): Promise<string | null> =>
    appCredentialServices.resolver.resolve(keyRef(id)),
  status: (id: VectorizerID): Promise<CredentialStatus> =>
    appCredentialServices.manager.status(keyRef(id)),
  /** Saves a key, or takes the saved one away when it is blank. */
  async set(id: VectorizerID, typed: string): Promise<void> {
    const key = typed.trim()
    const { manager } = appCredentialServices
    await (key ? manager.set(keyRef(id), key) : manager.clear(keyRef(id)))
  }
}
