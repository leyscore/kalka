import { uniqBy } from 'es-toolkit'

import { AI_PROVIDERS } from '@kalka/core/constants'

import { SPEECH_CREDENTIALS } from '@/app/ai/dictation/services/credentials'
import { aiModelSettings, modelConnectionCredentialRef } from '@/app/ai/models'
import { SERVER_TOKEN_REF } from '@/app/collab/server/credential'
import { DRAWING_KEY_REFS } from '@/app/editor/drawing-services/keys'
import { mcpConnectionCredentialRef } from '@/app/integrations/mcp/secrets'
import { mcpConnectionSettings } from '@/app/integrations/mcp/store'
import { storageCredentialRefs, storageProviders } from '@/app/integrations/storage'

import { setBrowserCredentialPersistence } from './app'
import { PEXELS_CREDENTIAL, providerCredentialRef, UNSPLASH_CREDENTIAL } from './migration'
import { credentialKey } from './reference'
import type { CredentialRef } from './types'

const takesKey = (provider: string) => !provider.startsWith('acp:')

/** Every secret the app may have saved. One missing here is left behind when keys move. */
export function appCredentialRefs(): CredentialRef[] {
  const providers = AI_PROVIDERS.filter(({ id }) => takesKey(id))
  const models = aiModelSettings.value.connections.filter(({ providerID }) => takesKey(providerID))
  const servers = mcpConnectionSettings.value.connections
  const everySecret = [
    SERVER_TOKEN_REF,
    PEXELS_CREDENTIAL,
    UNSPLASH_CREDENTIAL,
    ...DRAWING_KEY_REFS,
    ...Object.values(SPEECH_CREDENTIALS),
    ...providers.map(({ id }) => providerCredentialRef(id)),
    ...models.map((connection) => modelConnectionCredentialRef(connection)),
    ...servers.map(({ id }) => mcpConnectionCredentialRef(id)),
    ...storageProviders.flatMap(({ id }) => storageCredentialRefs(id))
  ]
  return uniqBy(everySecret, credentialKey)
}

export function setAppCredentialPersistence(remembered: boolean): Promise<void> {
  return setBrowserCredentialPersistence(remembered, appCredentialRefs())
}
