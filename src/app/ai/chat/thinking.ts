import { computed, shallowRef } from 'vue'

import { designModelProfile } from '@/app/ai/models'
import type { AIModelProfileId, ThinkingLevel } from '@/app/ai/models/types'

interface ComposerChoice {
  /** The Design profile it was made for; switching profiles drops it. */
  profileId: AIModelProfileId | null
  level: ThinkingLevel
}

const chosen = shallowRef<ComposerChoice | null>(null)
const profileId = () => designModelProfile.value?.id ?? null

/** The level the next direct-model message uses: the composer's choice, or the profile's. */
export const chatThinkingLevel = computed<ThinkingLevel>({
  get() {
    const kept = chosen.value?.profileId === profileId() ? chosen.value.level : undefined
    return kept ?? designModelProfile.value?.thinkingLevel ?? 'default'
  },
  set(level) {
    chosen.value = { profileId: profileId(), level }
  }
})
