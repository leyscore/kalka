import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, type Ref } from 'vue'

import {
  drawingKeys,
  useDrawingKeyOrigins,
  type DrawingKeyOrigins
} from '@/app/editor/drawing-services/keys'
import type { DrawingServiceID } from '@/app/editor/drawing-services/services'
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

/** Whoever takes a key here: a photo library, or a service that draws. */
export type MediaKeyService = keyof typeof libraries | DrawingServiceID

/** A service's own key; one it borrows from the chat is changed where the models are. */
function drawingKey(service: DrawingServiceID, origins: Ref<DrawingKeyOrigins | null>) {
  return {
    status: computed(() => (origins.value?.[service] === 'drawing' ? 'configured' : 'missing')),
    set: (key: string) => drawingKeys.set(service, key)
  }
}

/** Edits the key of one image service. */
export function useMediaKeyEditor(service: MediaKeyService) {
  const key = ref('')
  const { status, set } =
    service === 'pexels' || service === 'unsplash'
      ? libraries[service]
      : drawingKey(service, useDrawingKeyOrigins())
  const removed = ref(false)
  const busy = ref(false)
  const error = ref('')

  const { isGone } = useLatest()
  tryOnScopeDispose(() => (key.value = ''))

  /** True once saved, unless the editor was closed meanwhile. */
  async function save(): Promise<boolean> {
    if (busy.value || isGone()) return false
    busy.value = true
    error.value = ''
    try {
      const typed = key.value.trim()
      if (typed || removed.value) await set(typed)
      return !isGone()
    } catch (cause) {
      if (!isGone()) error.value = failureText(cause)
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    key,
    busy,
    keyStatus: computed(() => (removed.value ? 'missing' : status.value)),
    error,
    dirty: computed(() => removed.value || key.value.length > 0),
    save,
    clearCredential(): void {
      if (busy.value) return
      key.value = ''
      removed.value = true
    }
  }
}
