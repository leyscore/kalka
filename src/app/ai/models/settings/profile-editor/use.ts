import { tryOnScopeDispose } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, reactive, ref, shallowRef, toRaw, watch, type Ref } from 'vue'

import type { AIProviderID } from '@kalka/core/constants'

import { refreshAIProviderStatus } from '@/app/ai/chat/storage'
import {
  canRemoveModelProfile,
  createModelProfileDraft,
  modelConnectionUsageCount,
  modelProfile,
  removeModelProfile,
  saveModelProfileDraft,
  setModelConnectionAPIKey
} from '@/app/ai/models'
import { failureText } from '@/app/settings/failure'
import type { SettingsSaveResult } from '@/app/settings/save-result'

import { useProfileConnection } from './connection'
import { useProfileModelSelection, type ProfileModelLabels } from './selection'

/** Edits one model, or a new one without an id: a draft, saved with its key or thrown away. */
export function useModelProfileEditor(
  profileId: string | undefined,
  typedKey: Ref<string>,
  labels: Readonly<Ref<ProfileModelLabels>>
) {
  const draft = reactive(createModelProfileDraft(profileId))
  const untouched = structuredClone(toRaw(draft))
  const model = useProfileModelSelection(draft, labels)
  const connection = useProfileConnection(draft, typedKey)

  const busy = ref(false)
  const failure = shallowRef<{ message: string; result: SettingsSaveResult } | null>(null)
  const keyChanged = computed(() => typedKey.value.length > 0 || connection.keyRemoved.value)

  tryOnScopeDispose(() => {
    typedKey.value = ''
  })
  // What the test proved holds only for the model and the address it tried.
  watch(
    () => [draft.modelID, draft.customModelID, draft.customBaseURL, draft.customAPIType],
    connection.forgetTest
  )

  /** Runs one change at a time and keeps what went wrong; `partial` once some of it was saved. */
  async function change(work: (saved: () => void) => Promise<boolean>): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    failure.value = null
    let result: SettingsSaveResult = 'failed'
    try {
      return await work(() => {
        result = 'partial'
      })
    } catch (cause) {
      failure.value = { message: failureText(cause), result }
      return false
    } finally {
      busy.value = false
    }
  }

  function save(): Promise<boolean> {
    return change(async (saved) => {
      model.applyKnownModel()
      if (!draft.name.trim()) draft.name = model.modelName.value || model.providerName.value
      const { id, connectionId } = saveModelProfileDraft(draft)
      saved()
      // When the key fails to save, trying again must change this model, not add a second one.
      draft.profileId = id
      draft.sourceConnectionId = connectionId
      if (typedKey.value.trim() || connection.keyRemoved.value) {
        await setModelConnectionAPIKey(connectionId, typedKey.value)
        await refreshAIProviderStatus()
        typedKey.value = ''
      }
      return true
    })
  }

  const canDelete = computed(() => profileId !== undefined && canRemoveModelProfile(profileId))

  function remove(): Promise<boolean> {
    return change(async () => {
      const removed = profileId && canDelete.value ? modelProfile(profileId) : null
      if (!removed) return false
      // The key goes with the last model that used it.
      if (modelConnectionUsageCount(removed.connectionId) === 1) {
        await setModelConnectionAPIKey(removed.connectionId, '')
      }
      removeModelProfile(removed.id)
      await refreshAIProviderStatus()
      return modelProfile(removed.id) === null
    })
  }

  return {
    draft,
    model,
    connection,
    busy,
    failure,
    canDelete,
    dirty: computed(() => keyChanged.value || !isEqual(draft, untouched)),
    save,
    remove,
    updateProvider(id: AIProviderID): void {
      model.updateProvider(id)
      connection.startOver()
    },
    updateModel(id: string): void {
      model.updateModel(id)
      connection.forgetTest()
    },
    removeKey(): void {
      if (busy.value) return
      failure.value = null
      connection.removeKey()
    }
  }
}
