import { tryOnMounted, tryOnScopeDispose } from '@vueuse/core'
import { isEqual, mapValues } from 'es-toolkit'
import { computed, ref, watch, type Ref } from 'vue'

import {
  activeStorageProviderID,
  readStoragePreferences,
  storageCredentialStatuses,
  storageProviderRegistry,
  writeStoragePreference
} from '@/app/integrations/storage'
import type { StorageProviderID } from '@/app/integrations/storage/types'
import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import { failureText } from '@/app/settings/failure'
import { useLatest } from '@/app/settings/latest'
import type { SettingsSaveResult } from '@/app/settings/save-result'
import { resumeStorageSync } from '@/app/storage/sync'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { testStorageDraft } from './draft'

type Drafts = Record<string, string>

const appServices = {
  readPreferences: readStoragePreferences,
  writePreference: writeStoragePreference,
  statuses: storageCredentialStatuses,
  manager: appCredentialServices.manager,
  test: testStorageDraft,
  resume: resumeStorageSync,
  changed(providerId: StorageProviderID): void {
    emitStorageWorkspaceEvent({ providerId, kind: 'changed' })
  }
}

/**
 * The bucket files are kept in. Everything typed stays a draft, keys included, until Save, and a
 * test tries the draft without keeping any of it.
 */
export function useStorageSettings(
  credentialDrafts: Ref<Drafts> = ref<Drafts>({}),
  services = appServices
) {
  const edit = useLatest()
  const lookup = useLatest()
  const provider = computed(() => storageProviderRegistry.get(activeStorageProviderID.value))
  const savedPreferences = (): Drafts => ({ ...services.readPreferences(provider.value.id) })

  const preferenceDrafts = ref(savedPreferences())
  const untouched = ref(savedPreferences())
  const removed = ref(new Set<string>())
  const savedStatuses = ref<Record<string, CredentialStatus>>({})
  const operation = ref<'save' | 'test' | null>(null)
  const error = ref('')
  const saveResult = ref<SettingsSaveResult | null>(null)

  tryOnScopeDispose(() => {
    credentialDrafts.value = {}
  })

  const busy = computed(() => operation.value !== null)
  const dirty = computed(
    () =>
      removed.value.size > 0 ||
      Object.values(credentialDrafts.value).some(Boolean) ||
      !isEqual(preferenceDrafts.value, untouched.value)
  )
  const credentialStatuses = computed(() => ({
    ...savedStatuses.value,
    ...Object.fromEntries([...removed.value].map((id) => [id, 'missing' as const]))
  }))
  const configured = computed(() => {
    const { preferenceFields, credentialFields } = provider.value
    const preferences = savedPreferences()
    return (
      preferenceFields.every(({ id, required }) => !required || preferences[id]?.trim()) &&
      credentialFields.every(
        ({ id, required }) => !required || savedStatuses.value[id] === 'configured'
      )
    )
  })

  async function readStatuses(): Promise<void> {
    const wanted = lookup.begin()
    const { id, credentialFields } = provider.value
    let found: Record<string, CredentialStatus>
    try {
      found = await services.statuses(id)
    } catch {
      found = Object.fromEntries(credentialFields.map((field) => [field.id, 'unavailable']))
    }
    if (wanted() && provider.value.id === id) savedStatuses.value = found
  }

  /** Forgets the drafts and what became of them. */
  function reset(): void {
    edit.supersede()
    preferenceDrafts.value = savedPreferences()
    untouched.value = savedPreferences()
    credentialDrafts.value = {}
    removed.value.clear()
    error.value = ''
    saveResult.value = null
    void readStatuses()
  }

  function clearCredential(id: string): void {
    if (busy.value || !provider.value.credentialFields.some((field) => field.id === id)) return
    credentialDrafts.value = { ...credentialDrafts.value, [id]: '' }
    removed.value.add(id)
  }

  /** What Save has to do, taken from the drafts before anything can change them. */
  function plannedWrites(): Array<() => void | Promise<void>> {
    const { id: target, preferenceFields, credentialFields } = provider.value
    const preferences = { ...preferenceDrafts.value }
    const secrets = mapValues(credentialDrafts.value, (secret) => secret.trim())
    return [
      ...preferenceFields.map(
        ({ id }) =>
          () =>
            services.writePreference(target, id, preferences[id] ?? '')
      ),
      ...credentialFields
        .filter(({ id }) => secrets[id] || removed.value.has(id))
        .map(({ id }) => {
          const reference = credentialRef(target, id)
          return () =>
            secrets[id]
              ? services.manager.set(reference, secrets[id])
              : services.manager.clear(reference)
        })
    ]
  }

  /** The preferences and the system's keychain cannot be written as one, so half can be kept. */
  async function save(): Promise<SettingsSaveResult> {
    if (busy.value || edit.isGone()) return 'failed'
    const wanted = edit.begin()
    const target = provider.value.id
    let unfinished: SettingsSaveResult = 'failed'
    operation.value = 'save'
    error.value = ''
    saveResult.value = null
    try {
      for (const write of plannedWrites()) {
        if (!wanted()) return unfinished
        await write()
        unfinished = 'partial'
      }
      if (!wanted()) return unfinished
      reset()
      services.resume().catch(() => {
        console.warn('[Storage] Could not resume synchronization after saving settings')
      })
      saveResult.value = 'saved'
      return 'saved'
    } catch (cause) {
      if (wanted()) {
        error.value = failureText(cause)
        saveResult.value = unfinished
        await readStatuses()
      }
      return unfinished
    } finally {
      operation.value = null
      // The home page stays mounted, and lists the bucket again only when told to.
      if (unfinished === 'partial') services.changed(target)
    }
  }

  async function testConnection() {
    if (busy.value || edit.isGone()) return null
    const wanted = edit.follow()
    const secrets = { ...credentialDrafts.value }
    operation.value = 'test'
    try {
      const result = await services.test(
        provider.value.id,
        { ...preferenceDrafts.value },
        secrets,
        [...removed.value].filter((id) => !secrets[id]?.trim())
      )
      return wanted() ? result : null
    } catch (cause) {
      return wanted() ? { ok: false as const, message: failureText(cause) } : null
    } finally {
      operation.value = null
    }
  }

  watch(activeStorageProviderID, () => {
    savedStatuses.value = {}
    reset()
  })
  tryOnMounted(() => void readStatuses())

  return {
    provider,
    preferenceDrafts,
    credentialDrafts,
    credentialStatuses,
    configured,
    operation,
    busy,
    dirty,
    error,
    saveResult,
    reset,
    cancel: reset,
    clearCredential,
    save,
    testConnection
  }
}
