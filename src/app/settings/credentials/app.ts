import { ref } from 'vue'

import { IS_TAURI } from '@kalka/core/constants'

import { BrowserCredentialStore } from './browser'
import { MemoryCredentialStore } from './memory'
import { NativeCredentialStore } from './native'
import { createCredentialServices } from './services'
import {
  browserRemembersCredentials,
  hasLegacyCredentialStorage,
  setBrowserRemembersCredentials
} from './storage'
import { SwitchableCredentialStore } from './switchable'
import type { CredentialRef } from './types'

// Keys that were remembered as plain text stay remembered once they are encrypted.
if (hasLegacyCredentialStorage()) setBrowserRemembersCredentials(true)

/** Whether a browser keeps keys between visits. The desktop app always does, in the keychain. */
export const browserCredentialsRemembered = ref(!IS_TAURI && browserRemembersCredentials())

function browserStore(remembered: boolean) {
  return remembered ? new BrowserCredentialStore() : new MemoryCredentialStore()
}

export const appCredentialStore = new SwitchableCredentialStore(
  IS_TAURI ? new NativeCredentialStore() : browserStore(browserCredentialsRemembered.value)
)

export const appCredentialServices = createCredentialServices(appCredentialStore)

/** Moves the given keys to where the person's new choice keeps them, then records the choice. */
export async function setBrowserCredentialPersistence(
  remembered: boolean,
  references: CredentialRef[]
): Promise<void> {
  if (IS_TAURI) return
  const store = browserStore(remembered)
  await appCredentialStore.switchTo(store, references, { clearPrevious: !remembered })
  setBrowserRemembersCredentials(remembered)
  browserCredentialsRemembered.value = remembered
}
