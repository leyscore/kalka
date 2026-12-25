import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'

import { DRAWING_SERVICE_IDS, type DrawingServiceID } from './services'

/** Named after vectorizing, which came first: another name would lose the keys already saved. */
const keyRef = (id: DrawingServiceID): CredentialRef => credentialRef(`vectorize-${id}`, 'api-key')

export const DRAWING_KEY_REFS: readonly CredentialRef[] = DRAWING_SERVICE_IDS.map(keyRef)

/** Each service's key, in the credential store: the same one for all that is asked of it. */
export const drawingKeys = {
  read: (id: DrawingServiceID): Promise<string | null> =>
    appCredentialServices.resolver.resolve(keyRef(id)),
  status: (id: DrawingServiceID): Promise<CredentialStatus> =>
    appCredentialServices.manager.status(keyRef(id)),
  /** Saves a key, or takes the saved one away when it is blank. */
  async set(id: DrawingServiceID, typed: string): Promise<void> {
    const key = typed.trim()
    const { manager } = appCredentialServices
    await (key ? manager.set(keyRef(id), key) : manager.clear(keyRef(id)))
  }
}
