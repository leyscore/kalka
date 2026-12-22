import { shallowRef, watch } from 'vue'

import type { StorageProviderID } from '@/app/integrations/storage'

const lastChange = shallowRef<{ providerId: StorageProviderID }>()

/** Says that a workspace no longer has the documents it last listed. */
export function announceWorkspaceChange(providerId: StorageProviderID): void {
  lastChange.value = { providerId }
}

/** Calls back with each workspace that changes, until the function it answers is called. */
export function onWorkspaceChange(listener: (providerId: StorageProviderID) => void): () => void {
  return watch(lastChange, (change) => change && listener(change.providerId), { flush: 'sync' })
}
