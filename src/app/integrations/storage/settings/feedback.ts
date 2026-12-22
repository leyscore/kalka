import * as v from 'valibot'
import { computed, type Ref } from 'vue'

import {
  requiredSetting,
  requiredSettingsURL,
  validSettingsURL,
  type SettingsValidationMessages
} from '@/app/settings/validation/schema'
import { useSettingsValidation } from '@/app/settings/validation/use'

import type { StoragePreferenceField } from '../types'
import type { useStorageSettings } from './use'

/** A secret's place in the form, apart from a preference that would go by the same name. */
const secretKey = (id: string) => `credential:${id}`

function preferenceSchema(
  { kind, required }: StoragePreferenceField,
  messages: SettingsValidationMessages
) {
  if (required) {
    return kind === 'url' ? requiredSettingsURL(messages) : requiredSetting(messages.requiredField)
  }
  const optional = (value: string) => kind !== 'url' || !value.trim() || validSettingsURL(value)
  return v.pipe(v.string(), v.check(optional, messages.invalidURL))
}

/** What the storage editor says is wrong. Settings save without the keys, a test needs them. */
export function useStorageSettingsFeedback(
  storage: ReturnType<typeof useStorageSettings>,
  messages: Readonly<Ref<SettingsValidationMessages>>
) {
  const { provider, preferenceDrafts, credentialDrafts, credentialStatuses } = storage
  const values = computed(() => {
    const { preferenceFields, credentialFields } = provider.value
    const answers: Record<string, string | boolean> = {}
    for (const { id } of preferenceFields) answers[id] = preferenceDrafts.value[id] ?? ''
    for (const { id } of credentialFields) {
      const saved = credentialStatuses.value[id] === 'configured'
      answers[secretKey(id)] = saved || Boolean(credentialDrafts.value[id]?.trim())
    }
    return answers
  })

  return useSettingsValidation(values, (intent) => {
    const { preferenceFields, credentialFields } = provider.value
    const secret = (required: boolean) =>
      v.pipe(
        v.boolean(),
        v.check((there: boolean) => there || !required, messages.value.requiredField)
      )
    return v.object({
      ...Object.fromEntries(
        preferenceFields.map((field) => [field.id, preferenceSchema(field, messages.value)])
      ),
      ...Object.fromEntries(
        credentialFields.map(({ id, required }) => [
          secretKey(id),
          secret(intent === 'test' && Boolean(required))
        ])
      )
    })
  })
}
