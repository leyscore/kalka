import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch } from 'vue'

import { vectorizeProviderID } from '@/app/editor/vectorize'
import { useVectorizeSettings } from '@/app/editor/vectorize/settings/use'
import {
  pexelsKeyStatus,
  setPexelsKey,
  setUnsplashKey,
  unsplashKeyStatus
} from '@/app/settings/credentials/media'
import { failureText } from '@/app/settings/failure'
import { useLatest } from '@/app/settings/latest'

const libraries = {
  pexels: { status: pexelsKeyStatus, set: setPexelsKey },
  unsplash: { status: unsplashKeyStatus, set: setUnsplashKey }
}

export type MediaSettingsService = keyof typeof libraries | 'vectorize'

/** Edits the key of one image service, and for vectorization also which provider does it. */
export function useMediaSettingsEditor(service: MediaSettingsService) {
  const key = ref('')
  const providerID = ref(vectorizeProviderID.value)
  const chosenBefore = providerID.value
  const vector = service === 'vectorize' ? useVectorizeSettings(key, providerID) : null
  const library = service === 'vectorize' ? null : libraries[service]
  const removed = ref(false)
  const busy = ref(false)
  const failure = ref('')

  const { isGone } = useLatest()
  tryOnScopeDispose(() => (key.value = ''))
  // The removal was for the key of the provider shown until now.
  watch(providerID, () => (removed.value = false), { flush: 'sync' })

  async function store(): Promise<boolean> {
    const typed = key.value.trim()
    if (library) {
      if (typed || removed.value) await library.set(typed)
      return true
    }
    if (!vector) return false
    const clearing = removed.value && !typed
    if (!(await (clearing ? vector.clearCredential() : vector.saveCredential()))) return false
    if (!isGone()) vectorizeProviderID.value = providerID.value
    return true
  }

  /** True once saved, unless the editor was closed meanwhile. */
  async function save(): Promise<boolean> {
    if (busy.value || isGone()) return false
    busy.value = true
    failure.value = ''
    try {
      return (await store()) && !isGone()
    } catch (cause) {
      if (!isGone()) failure.value = failureText(cause)
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    key,
    providerID,
    vector,
    busy,
    keyStatus: computed(() =>
      removed.value ? 'missing' : (vector?.keyStatus ?? library?.status)?.value
    ),
    error: computed(() => failure.value || vector?.error.value || ''),
    dirty: computed(
      () => removed.value || key.value.length > 0 || providerID.value !== chosenBefore
    ),
    save,
    clearCredential(): void {
      if (busy.value) return
      key.value = ''
      removed.value = true
    }
  }
}
