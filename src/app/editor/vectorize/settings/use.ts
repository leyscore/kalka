import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch, type Ref } from 'vue'

import {
  setVectorizeCredential,
  vectorizeCredentialStatus,
  vectorizeProviderID,
  VECTORIZE_PROVIDER_DEFINITIONS,
  type VectorizeProviderID
} from '@/app/editor/vectorize'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import { failureText } from '@/app/settings/failure'
import { useLatest } from '@/app/settings/latest'

const appServices = { status: vectorizeCredentialStatus, set: setVectorizeCredential }

/** The key of the provider that vectorizes images. Each has its own; picking one looks for it. */
export function useVectorizeSettings(
  keyDraft: Ref<string>,
  selected: Readonly<Ref<VectorizeProviderID>> = vectorizeProviderID,
  services = appServices
) {
  const request = useLatest()
  const keyStatus = ref<CredentialStatus>('missing')
  const error = ref('')
  tryOnScopeDispose(() => {
    keyDraft.value = ''
  })

  async function readStatus(): Promise<void> {
    const wanted = request.begin()
    try {
      const status = await services.status(selected.value)
      if (wanted()) keyStatus.value = status
    } catch (cause) {
      if (wanted()) error.value = failureText(cause)
    }
  }

  /** Writes the key, or takes it away when empty; false when it failed or came too late. */
  async function write(typed: string, stored: string): Promise<boolean> {
    if (request.isGone()) return false
    const wanted = request.begin()
    error.value = ''
    try {
      await services.set(selected.value, stored)
      if (!wanted()) return false
      if (keyDraft.value === typed) keyDraft.value = ''
      await readStatus()
      return !request.isGone()
    } catch (cause) {
      if (wanted()) error.value = failureText(cause)
      return false
    }
  }

  watch(
    selected,
    () => {
      keyDraft.value = ''
      keyStatus.value = 'missing'
      error.value = ''
      void readStatus()
    },
    { immediate: true, flush: 'sync' }
  )

  return {
    keyStatus,
    error,
    provider: computed(() =>
      VECTORIZE_PROVIDER_DEFINITIONS.find(({ id }) => id === selected.value)
    ),
    providerOptions: VECTORIZE_PROVIDER_DEFINITIONS.map(({ id, name }) => ({
      value: id,
      label: name
    })),
    async saveCredential(): Promise<boolean> {
      const typed = keyDraft.value
      return typed.trim() ? write(typed, typed) : !request.isGone()
    },
    clearCredential: () => write(keyDraft.value, '')
  }
}
