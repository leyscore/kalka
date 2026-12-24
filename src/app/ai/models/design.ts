import { computed } from 'vue'

import { DEFAULT_AI_PROVIDER } from '@kalka/core/constants'

import { resolveAIModelRole } from '@/app/ai/models/store'

/** The model that draws and how it is reached, as the chat follows them. */

const design = computed(() => resolveAIModelRole('design'))

export const designModelProfile = computed(() => design.value?.profile ?? null)
export const designModelConnection = computed(() => design.value?.connection ?? null)
export const designProviderID = computed(
  () => designModelConnection.value?.providerID ?? DEFAULT_AI_PROVIDER
)
