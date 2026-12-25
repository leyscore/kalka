import { computedAsync } from '@vueuse/core'
import { ref } from 'vue'

import {
  aiModelSettings,
  modelConnectionCredentialStatus,
  modelCredentialRevision,
  resolveModelConnectionAPIKey
} from '@/app/ai/models'
import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialRef } from '@/app/settings/credentials/types'

import { DRAWING_SERVICE_IDS, type DrawingServiceID } from './services'

/** Named after vectorizing, which came first: another name would lose the keys already saved. */
const keyRef = (id: DrawingServiceID): CredentialRef => credentialRef(`vectorize-${id}`, 'api-key')

export const DRAWING_KEY_REFS: readonly CredentialRef[] = DRAWING_SERVICE_IDS.map(keyRef)

/** Where a service's key is from: given for drawing, or for a model of the chat. */
export type KeyOrigin = 'drawing' | 'chat'

/** The chat's connection to the service whose key is there; only OpenRouter serves both. */
async function chatConnection(id: DrawingServiceID): Promise<string | null> {
  if (id !== 'openrouter') return null
  // A key given for another address is not the service's.
  const connections = aiModelSettings.value.connections.filter(
    ({ providerID, customBaseURL }) => providerID === id && !customBaseURL
  )
  for (const connection of connections) {
    if ((await modelConnectionCredentialStatus(connection.id)) === 'configured') {
      return connection.id
    }
  }
  return null
}

/** Counts the keys saved here, as the store that keeps them is not reactive. */
const revision = ref(0)

/** Each service's key, in the credential store: the same one for all that is asked of it. */
export const drawingKeys = {
  async read(id: DrawingServiceID): Promise<string | null> {
    const given = await appCredentialServices.resolver.resolve(keyRef(id))
    if (given) return given
    const connection = await chatConnection(id)
    return connection && resolveModelConnectionAPIKey(connection)
  },
  async origin(id: DrawingServiceID): Promise<KeyOrigin | null> {
    const status = await appCredentialServices.manager.status(keyRef(id))
    if (status === 'configured') return 'drawing'
    return (await chatConnection(id)) === null ? null : 'chat'
  },
  /** Saves a key, or takes the saved one away when it is blank. */
  async set(id: DrawingServiceID, typed: string): Promise<void> {
    const key = typed.trim()
    const { manager } = appCredentialServices
    try {
      await (key ? manager.set(keyRef(id), key) : manager.clear(keyRef(id)))
    } finally {
      revision.value++
    }
  }
}

export type DrawingKeyOrigins = Partial<Record<DrawingServiceID, KeyOrigin | null>>

/** Where each key is from; one the store fails to look for is left out. */
export async function drawingKeyOrigins(): Promise<DrawingKeyOrigins> {
  const origins: DrawingKeyOrigins = {}
  await Promise.allSettled(
    DRAWING_SERVICE_IDS.map(async (id) => {
      origins[id] = await drawingKeys.origin(id)
    })
  )
  return origins
}

/** The same for a view, which follows the keys saved meanwhile; null until the store answers. */
export function useDrawingKeyOrigins() {
  return computedAsync<DrawingKeyOrigins | null>(() => {
    // Read before anything is awaited, or they would not be followed.
    void [revision.value, modelCredentialRevision.value, aiModelSettings.value.connections]
    return drawingKeyOrigins()
  }, null)
}
