import { tryOnScopeDispose } from '@vueuse/core'
import { computed, onMounted, ref } from 'vue'

import { dictationChoice } from '@/app/ai/dictation/choice'
import {
  setSpeechKey,
  speechKeySaved,
  type KeyedSpeechService
} from '@/app/ai/dictation/services/keys'

/** The key of one speech service. Saving it puts the service to use, forgetting it stops that. */
export function useSpeechKeyEditor(service: KeyedSpeechService) {
  const key = ref('')
  const found = ref(false)
  const removed = ref(false)
  const busy = ref(false)
  const failed = ref(false)

  onMounted(async () => (found.value = await speechKeySaved(service)))
  tryOnScopeDispose(() => (key.value = ''))

  /** Whether the key is saved, or there was nothing to change. */
  async function save(): Promise<boolean> {
    const typed = key.value.trim()
    if (!typed && !removed.value) return true
    busy.value = true
    failed.value = false
    try {
      await setSpeechKey(service, typed)
      if (typed) dictationChoice.value = service
      else if (dictationChoice.value === service) dictationChoice.value = 'auto'
      return true
    } catch {
      // A credential store's own words may say too much.
      failed.value = true
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    key,
    saved: computed(() => found.value && !removed.value),
    busy,
    failed,
    dirty: computed(() => removed.value || key.value.length > 0),
    save,
    clear(): void {
      key.value = ''
      removed.value = true
    }
  }
}
