import { groupBy } from 'es-toolkit'
import { computed, ref, watch } from 'vue'

import {
  AI_PROVIDERS,
  HARNESS_PROVIDER_ID,
  KALKA_AI_PROVIDER_ID,
  type AIProviderID
} from '@kalka/core/constants'

import {
  aiModelSettings,
  modelConnection,
  modelConnectionCredentialStatus,
  modelCredentialRevision,
  needsServerAddress
} from '@/app/ai/models'
import { hasKeyItNeeds, isAgentProviderID } from '@/app/ai/models/provider'
import { modelProviderName } from '@/app/ai/models/provider-name'
import type { AIModelConnection } from '@/app/ai/models/types'
import { kalkaCloudAI } from '@/app/ai/providers/kalka/availability'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import { useLatest } from '@/app/settings/latest'

/** What stands between a model and its first answer; `own-sign-in` leaves that to its agent. */
export type ModelReadiness =
  | 'connected'
  | 'own-sign-in'
  | 'unavailable'
  | 'needs-address'
  | 'needs-key'

/** Whether a model can be used, as far as Kalka can tell. */
export function isUsable(readiness: ModelReadiness): boolean {
  return readiness === 'connected' || readiness === 'own-sign-in'
}

/** What a connection rests on: an agent's subscription, a key, a server, or Kalka's credits. */
export type ConnectionKind = 'agent' | 'key' | 'server' | 'credits'

function connectionKind(provider: AIProviderID): ConnectionKind {
  if (provider === KALKA_AI_PROVIDER_ID) return 'credits'
  if (isAgentProviderID(provider)) return 'agent'
  return provider.endsWith('-compatible') ? 'server' : 'key'
}

function readiness(
  connection: AIModelConnection | null,
  key: CredentialStatus | undefined
): ModelReadiness {
  const provider = connection?.providerID ?? ''
  if (provider.startsWith('acp:')) return 'own-sign-in'
  // Paid with the workspace's credits, so all it takes is a Cloud that offers it.
  if (provider === KALKA_AI_PROVIDER_ID) return kalkaCloudAI.value ? 'connected' : 'unavailable'
  // The chat asks to connect such a server too, whether or not it has a key.
  if (connection && needsServerAddress(connection)) return 'needs-address'
  if (connection && hasKeyItNeeds(connection.providerID, key)) return 'connected'
  // Pi signs in by itself; a key only adds the AI Gateway.
  if (provider === HARNESS_PROVIDER_ID) return 'own-sign-in'
  return key === 'locked' || key === 'unavailable' ? 'unavailable' : 'needs-key'
}

/** The person's models as Settings lists them, each with whether it can be used as it is. */
export function useModelSettings() {
  const request = useLatest()
  const keys = ref<Record<string, CredentialStatus>>({})

  async function refreshStatuses(): Promise<void> {
    const wanted = request.begin()
    const found = await Promise.all(
      aiModelSettings.value.connections.map(async ({ id }): Promise<[string, CredentialStatus]> => {
        try {
          return [id, await modelConnectionCredentialStatus(id)]
        } catch {
          // One key that cannot be read marks its own models and leaves the others alone.
          return [id, 'unavailable']
        }
      })
    )
    if (wanted()) keys.value = Object.fromEntries(found)
  }

  watch(
    () => [modelCredentialRevision.value, aiModelSettings.value.connections.map(({ id }) => id)],
    refreshStatuses,
    { immediate: true }
  )

  const models = computed(() =>
    aiModelSettings.value.models.map((profile) => {
      const connection = modelConnection(profile.connectionId)
      const provider = connection?.providerID ?? ''
      const id = profile.customModelID || profile.modelID
      const catalog = AI_PROVIDERS.find((definition) => definition.id === provider)?.models
      const key = keys.value[profile.connectionId]
      return {
        id: profile.id,
        connectionId: profile.connectionId,
        name: profile.name,
        capabilities: profile.capabilities,
        modelName: catalog?.find((model) => model.id === id)?.name || id,
        readiness: readiness(connection, key)
      }
    })
  )

  /** The same models under the connection each is reached by, in the order they were added. */
  const connections = computed(() => {
    const byConnection = groupBy(models.value, ({ connectionId }) => connectionId)
    return aiModelSettings.value.connections.flatMap(({ id, providerID }) => {
      const reached = byConnection[id] ?? []
      if (reached.length === 0) return []
      return [
        {
          id,
          provider: providerID,
          name: modelProviderName(providerID),
          kind: connectionKind(providerID),
          readiness: reached[0].readiness,
          models: reached
        }
      ]
    })
  })

  /** Whether the design model can answer, and so has to stay when another provider is added. */
  const designReady = computed(() => {
    const design = models.value.find(({ id }) => id === aiModelSettings.value.assignments.design)
    return design !== undefined && isUsable(design.readiness)
  })

  return { connections, designReady, refreshStatuses }
}

type ModelSettings = ReturnType<typeof useModelSettings>
/** One way to an AI as Settings lists it, with the models it reaches. */
export type ModelConnectionView = ModelSettings['connections']['value'][number]
