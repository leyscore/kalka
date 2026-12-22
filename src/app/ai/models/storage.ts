import { StorageSerializers, useLocalStorage } from '@vueuse/core'

/** Where the browser keeps the model settings, and where versions before them kept each field. */

const settings = useLocalStorage<unknown>('kalka:ai-model-settings', null, {
  serializer: StorageSerializers.object,
  writeDefaults: false
})

export type LegacyAIModelStorageKey =
  | 'ai-provider'
  | 'ai-model'
  | 'ai-custom-model'
  | 'ai-base-url'
  | 'ai-api-type'
  | 'ai-max-output-tokens'

/** A field as an earlier version saved it; read once, when there are no settings yet. */
export function readLegacyAIModelStorage(key: LegacyAIModelStorageKey): string | null {
  return useLocalStorage<string | null>(`kalka:${key}`, null, {
    serializer: StorageSerializers.string,
    writeDefaults: false
  }).value
}

export function readAIModelSettingsStorage(): unknown {
  return settings.value
}

export function writeAIModelSettingsStorage(value: unknown): void {
  settings.value = value
}
