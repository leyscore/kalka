import { computed, ref, shallowRef, watch, type Ref } from 'vue'

import {
  ACP_AGENTS,
  AI_PROVIDERS,
  HARNESS_PROVIDER_ID,
  type AIProviderID,
  type ModelOption
} from '@kalka/core/constants'

import type { AIModelProfileDraft } from '@/app/ai/models'
import { resolveModelsDevModel } from '@/app/ai/models/catalog'
import { useProviderModelCatalog } from '@/app/ai/models/catalog/use'
import { modelPickerOptions, type ModelPickerLabels } from '@/app/ai/models/picker/options'

/** The picker's entry for a model typed by hand. */
export const CUSTOM_MODEL = '__custom__'
const USUAL_OUTPUT_TOKENS = 16_384
const AGENT_PREFIX = 'acp:'

export type ProfileModelLabels = ModelPickerLabels & { customModel: string }

function providerNamed(id: AIProviderID) {
  return AI_PROVIDERS.find((provider) => provider.id === id)
}

/**
 * The provider and the model of the draft. What the catalog knows about a model fills in the
 * draft's capabilities and output limit; for one it does not know they are the person's to set.
 */
export function useProfileModelSelection(
  draft: AIModelProfileDraft,
  labels: Readonly<Ref<ProfileModelLabels>>
) {
  const isCustom = ref(
    draft.providerID === HARNESS_PROVIDER_ID || draft.customModelID.trim() !== ''
  )
  const inCatalog = shallowRef<ModelOption | null>(null)

  const kind = computed(() => {
    if (draft.providerID.startsWith(AGENT_PREFIX)) return 'acp'
    return draft.providerID === HARNESS_PROVIDER_ID ? 'harness' : 'api'
  })
  const providerDef = computed(() => providerNamed(draft.providerID) ?? AI_PROVIDERS[0])
  const { models } = useProviderModelCatalog(
    computed(() => draft.providerID),
    computed(() => providerDef.value.models)
  )

  const modelOptions = computed(() => {
    const listed = modelPickerOptions(models.value, providerDef.value.models, labels.value)
    if (!providerDef.value.supportsCustomModel) return listed
    const { recommendedModels, customModelGroup, customModel } = labels.value
    // Right after the recommended models: the picker caps its list, and past the cap nobody
    // would find it.
    const recommended = listed.findIndex((option) => option.group !== recommendedModels)
    return listed.toSpliced(recommended === -1 ? listed.length : recommended, 0, {
      value: CUSTOM_MODEL,
      label: customModel,
      description: '',
      meta: undefined,
      group: customModelGroup
    })
  })

  const knownModel = computed(() => {
    if (kind.value === 'acp') return null
    if (inCatalog.value || draft.customModelID.trim()) return inCatalog.value
    return models.value.find((model) => model.id === draft.modelID) ?? null
  })
  /** Null while the catalog does not know the model, so the person says what it can do. */
  const knownCapabilities = computed(() =>
    knownModel.value ? [...(knownModel.value.capabilities ?? ['tools' as const])] : null
  )
  const outputTokens = computed(
    () => knownModel.value?.recommendedMaxOutputTokens ?? USUAL_OUTPUT_TOKENS
  )
  const modelName = computed(() => {
    const id = draft.customModelID.trim() || draft.modelID
    return models.value.find((model) => model.id === id)?.name || id
  })
  const providerName = computed(() => {
    if (kind.value !== 'acp') return providerDef.value.name
    const agent = draft.providerID.slice(AGENT_PREFIX.length)
    return ACP_AGENTS.find(({ id }) => id === agent)?.name ?? draft.providerID
  })

  function applyKnownModel(): void {
    if (!knownCapabilities.value) return
    draft.capabilities = knownCapabilities.value
    draft.maxOutputTokens = outputTokens.value
  }

  function chosenModel(): string {
    return (isCustom.value ? draft.customModelID : draft.modelID).trim()
  }

  async function lookUp(): Promise<void> {
    if (kind.value === 'acp') {
      inCatalog.value = null
      return
    }
    const asked = { provider: draft.providerID, model: chosenModel() }
    const found = await resolveModelsDevModel(asked.provider, asked.model)
    if (asked.provider !== draft.providerID || asked.model !== chosenModel()) return
    inCatalog.value = found
    applyKnownModel()
  }

  function updateProvider(providerID: AIProviderID): void {
    const provider = providerNamed(providerID)
    const modelID = provider?.defaultModel ?? ''
    Object.assign(draft, {
      providerID,
      modelID,
      sourceConnectionId: null,
      customModelID: '',
      customBaseURL: '',
      customAPIType: 'completions'
    } satisfies Partial<AIModelProfileDraft>)
    isCustom.value = kind.value === 'harness'
    inCatalog.value = provider?.models.find((model) => model.id === modelID) ?? null
    if (kind.value === 'acp') {
      draft.capabilities = ['tools']
      draft.name = draft.name.trim() ? draft.name : providerName.value
    } else applyKnownModel()
    void lookUp()
  }

  function updateModel(modelID: string): void {
    isCustom.value = modelID === CUSTOM_MODEL
    draft.customModelID = ''
    if (isCustom.value) {
      inCatalog.value = null
      return
    }
    draft.modelID = modelID
    inCatalog.value = models.value.find((model) => model.id === modelID) ?? null
    applyKnownModel()
    void lookUp()
    if (!draft.name.trim()) draft.name = modelName.value
  }

  watch(
    () => draft.customModelID,
    () => {
      if (isCustom.value) void lookUp()
    }
  )
  void lookUp()

  return {
    kind,
    isCustom,
    providerDef,
    providerName,
    modelOptions,
    modelName,
    knownCapabilities,
    outputTokens,
    applyKnownModel,
    updateProvider,
    updateModel
  }
}
