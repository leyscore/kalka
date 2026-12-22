import { computed, ref, watch } from 'vue'

import { AI_PROVIDERS, HARNESS_PROVIDER_ID, KALKA_AI_PROVIDER_ID } from '@kalka/core/constants'

import {
  aiModelSettings,
  modelConnection,
  modelConnectionCredentialStatus,
  modelCredentialRevision,
  needsServerAddress
} from '@/app/ai/models'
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
  if (key === 'configured') return 'connected'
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
        name: profile.name,
        capabilities: profile.capabilities,
        providerName: modelProviderName(provider),
        modelName: catalog?.find((model) => model.id === id)?.name || id,
        hasKey: key === 'configured',
        readiness: readiness(connection, key)
      }
    })
  )

  return { models, refreshStatuses }
}
