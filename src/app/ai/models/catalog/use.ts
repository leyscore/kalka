import { shallowRef, watch, type Ref } from 'vue'

import type { AIProviderID, ModelOption } from '@kalka/core/constants'

import { listCatalogModels } from '@/app/ai/models/catalog'

/** The models of the chosen provider: `fallback` at once, then the whole list when it loads. */
export function useProviderModelCatalog(
  providerID: Readonly<Ref<AIProviderID>>,
  fallback: Readonly<Ref<ModelOption[]>>
) {
  const models = shallowRef<ModelOption[]>(fallback.value)
  watch(
    providerID,
    async (requested) => {
      models.value = fallback.value
      const listed = await listCatalogModels(requested)
      if (providerID.value === requested) models.value = listed
    },
    { immediate: true }
  )
  return { models }
}
