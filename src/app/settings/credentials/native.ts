import { invoke } from '@tauri-apps/api/core'

import { invalidateNativeCredentialAccess } from './access-state'
import {
  CredentialStoreError,
  type CredentialRef,
  type CredentialStatus,
  type CredentialStore,
  type CredentialStoreAvailability
} from './types'

/** Asks the desktop app, which answers a refusal with a code and a message. */
async function ask<Answer>(command: string, details?: Record<string, unknown>): Promise<Answer> {
  try {
    return await invoke<Answer>(command, details)
  } catch (refusal) {
    const { code, message } = (refusal ?? {}) as Partial<CredentialStoreError>
    throw new CredentialStoreError(
      code ?? 'failed',
      message ?? 'System credential operation failed'
    )
  }
}

/** Touching a secret can make the system ask the person, whose answer changes Kalka's access. */
async function askForSecret<Answer>(
  command: string,
  details: { reference: CredentialRef; value?: string }
): Promise<Answer> {
  try {
    return await ask<Answer>(command, details)
  } finally {
    invalidateNativeCredentialAccess()
  }
}

/** The system keychain. When it fails, so does the operation: secrets never go elsewhere. */
export class NativeCredentialStore implements CredentialStore {
  readonly backend = 'native'

  availability() {
    return ask<CredentialStoreAvailability>('credential_store_availability')
  }

  status(reference: CredentialRef) {
    return ask<CredentialStatus>('credential_status', { reference })
  }

  read(reference: CredentialRef) {
    return askForSecret<string | null>('credential_read', { reference })
  }

  async write(reference: CredentialRef, value: string) {
    await askForSecret('credential_write', { reference, value })
  }

  async remove(reference: CredentialRef) {
    await askForSecret('credential_remove', { reference })
  }
}
