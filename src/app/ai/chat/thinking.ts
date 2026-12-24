import { computed } from 'vue'

import { designModelProfile } from '@/app/ai/models'
import type { ThinkingLevel } from '@/app/ai/models/types'

/**
 * The level the next direct-model message uses. Chosen in the chat or in Settings, it is kept
 * with the model, so it holds after a restart and comes back when that model is chosen again.
 */
export const chatThinkingLevel = computed<ThinkingLevel>({
  get: () => designModelProfile.value?.thinkingLevel ?? 'default',
  set(level) {
    if (designModelProfile.value) designModelProfile.value.thinkingLevel = level
  }
})
