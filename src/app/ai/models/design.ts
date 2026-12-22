import { computed } from 'vue'

import { DEFAULT_AI_PROVIDER } from '@kalka/core/constants'

import { DEFAULT_MAX_OUTPUT_TOKENS } from '@/app/ai/models/saved'
import { resolveAIModelRole } from '@/app/ai/models/store'

/** The Design model's settings, as the chat follows them. */

const design = computed(() => resolveAIModelRole('design'))

export const designModelProfile = computed(() => design.value?.profile ?? null)
export const designModelConnection = computed(() => design.value?.connection ?? null)
export const designProviderID = computed(
  () => designModelConnection.value?.providerID ?? DEFAULT_AI_PROVIDER
)
export const designModelID = computed(() => designModelProfile.value?.modelID ?? '')
export const designCustomModelID = computed(() => designModelProfile.value?.customModelID ?? '')
export const designCustomBaseURL = computed(() => designModelConnection.value?.customBaseURL ?? '')
export const designCustomAPIType = computed(
  () => designModelConnection.value?.customAPIType ?? 'completions'
)
export const designMaxOutputTokens = computed(
  () => designModelProfile.value?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS
)
