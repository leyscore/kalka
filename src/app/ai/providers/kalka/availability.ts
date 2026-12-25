import { ref, watch } from 'vue'

import { serverAccount } from '@/app/collab/server/account'
import { cloudBilling, cloudWorkspaceOf, type CloudAI } from '@/app/collab/server/cloud-billing'
import { IS_BROWSER } from '@/constants'

/** The Cloud workspace whose AI credits pay for Kalka AI, and the models it offers. */
export interface KalkaCloudAI extends Pick<CloudAI, 'images'> {
  origin: string
  workspaceId: string
  models: readonly string[]
}

/** How the Cloud's relay is asked: it knows the person by its session cookie and this header. */
export const KALKA_RELAY_REQUEST = {
  headers: { 'X-Kalka-App': '1' },
  credentials: 'same-origin'
} as const satisfies RequestInit

export const kalkaRelayURL = ({ origin, workspaceId }: KalkaCloudAI): string =>
  `${origin}/api/cloud/workspaces/${workspaceId}/ai`

/**
 * Kalka AI of the Cloud workspace the app is signed in to, or null. It is offered only in the app
 * a Cloud serves, where the Cloud's session cookie reaches it, and once that Cloud offers AI.
 */
export const kalkaCloudAI = ref<KalkaCloudAI | null>(null)

let latest = 0

/** Ask the Cloud again, after the account or the workspace's plan changed. */
export async function refreshKalkaCloudAI(): Promise<KalkaCloudAI | null> {
  const request = ++latest
  const url = serverAccount.value?.url
  const place = url ? cloudWorkspaceOf(url) : null
  if (!IS_BROWSER || !place || place.origin !== window.location.origin) {
    kalkaCloudAI.value = null
    return null
  }
  const workspace = await cloudBilling.workspace(place.origin, place.id).catch(() => null)
  if (request !== latest) return kalkaCloudAI.value
  kalkaCloudAI.value = workspace?.ai?.ready
    ? {
        origin: place.origin,
        workspaceId: place.id,
        models: workspace.ai.models,
        images: workspace.ai.images
      }
    : null
  return kalkaCloudAI.value
}

watch(
  () => serverAccount.value?.url,
  () => void refreshKalkaCloudAI(),
  { immediate: true }
)
