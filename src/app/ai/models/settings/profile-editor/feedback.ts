import { computed, type Ref } from 'vue'

import { aiModelSettings } from '@/app/ai/models'
import { useSettingsValidation } from '@/app/settings/validation/use'

import { modelProfileSchema, type ModelProfileValidationMessages } from './schema'
import type { useModelProfileEditor } from './use'

/** What the model editor says is wrong, field by field. */
export function useModelProfileFeedback(
  { draft, model, connection }: ReturnType<typeof useModelProfileEditor>,
  typedKey: Readonly<Ref<string>>,
  messages: Readonly<Ref<ModelProfileValidationMessages>>
) {
  const values = computed(() => ({
    name: draft.name,
    modelID: draft.modelID,
    customModelID: draft.customModelID,
    baseURL: draft.customBaseURL,
    credential: connection.hasSavedKey.value || typedKey.value.trim() !== '',
    tools: (model.knownCapabilities.value ?? draft.capabilities).includes('tools')
  }))
  return useSettingsValidation(values, (intent) => {
    return modelProfileSchema(
      {
        intent,
        provider: model.providerDef.value,
        providerKind: model.kind.value,
        customModel: model.isCustom.value,
        design: aiModelSettings.value.assignments.design === draft.profileId
      },
      messages.value
    )
  })
}
