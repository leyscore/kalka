import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { tryOnScopeDispose } from '@vueuse/core'
import { computed, onMounted, ref, watch } from 'vue'

import { IS_TAURI } from '@kalka/core/constants'

import { useLatest } from '@/app/settings/latest'

import { invalidateNativeCredentialAccess, nativeCredentialAccessRevision } from '../access-state'
import { browserCredentialsRemembered } from '../app'
import { setRememberCredentials } from '../media'
import { createCredentialAccessCheck } from './access-check'

/** Whether a browser remembers keys, and on the desktop whether the keychain lets Kalka in. */
export function useCredentialSettings() {
  const busy = ref(false)
  const failed = ref(false)
  const noteFailure = () => {
    failed.value = true
  }
  const { paused, checkFailed, check } = createCredentialAccessCheck(() =>
    invoke<boolean>('credential_access_paused')
  )

  const remembered = computed({
    get: () => browserCredentialsRemembered.value,
    set: (remember) => void setRememberCredentials(remember).catch(noteFailure)
  })

  async function whileBusy(work: () => Promise<void>): Promise<void> {
    if (busy.value) return
    busy.value = true
    try {
      await work()
    } finally {
      busy.value = false
    }
  }

  const retryCheck = () => whileBusy(check)

  /** Lets Kalka ask the keychain again after the person refused it. */
  const retry = () =>
    whileBusy(async () => {
      failed.value = false
      const refused = await invoke('credential_retry_access').then(
        () => false,
        () => true
      )
      if (refused) return noteFailure()
      paused.value = false
      invalidateNativeCredentialAccess()
    })

  if (IS_TAURI) {
    watch(nativeCredentialAccessRevision, check, { immediate: true })
    followAccess(noteFailure)
  }

  return { busy, paused, failed, checkFailed, remembered, retry, retryCheck }
}

/** Hears from the desktop app when the keychain opens or closes, for as long as the page shows. */
function followAccess(onFailure: () => void): void {
  const page = useLatest()
  let stop: (() => void) | undefined
  tryOnScopeDispose(() => stop?.())

  onMounted(async () => {
    try {
      const unlisten = await listen('credential-access-changed', invalidateNativeCredentialAccess)
      if (page.isGone()) return unlisten()
      stop = unlisten
      // It may have changed before anyone listened.
      invalidateNativeCredentialAccess()
    } catch {
      if (!page.isGone()) onFailure()
    }
  })
}
