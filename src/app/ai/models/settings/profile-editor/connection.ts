import { computed, ref, shallowRef, type Ref } from 'vue'

import {
  testProviderConnection,
  type ProviderConnectionTestFailureReason
} from '@/app/ai/chat/connection-test'
import {
  findModelConnectionForDraft,
  modelConnectionCredentialStatus,
  resolveModelConnectionAPIKey,
  type AIModelProfileDraft
} from '@/app/ai/models'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import { useLatest } from '@/app/settings/latest'

/** Where the test of a model's connection stands. */
export type ConnectionTest =
  | { status: 'idle' | 'testing' | 'success' }
  | { status: 'error'; reason: ProviderConnectionTestFailureReason }

/** The key a model connects with, saved or just typed, and the test that tries it for real. */
export function useProfileConnection(draft: AIModelProfileDraft, typedKey: Ref<string>) {
  const lookup = useLatest()
  const attempt = useLatest()
  const status = ref<CredentialStatus>('missing')
  /** Taken away in the editor; the saved key goes only with Save. */
  const keyRemoved = ref(false)
  const test = shallowRef<ConnectionTest>({ status: 'idle' })

  async function readKeyStatus(): Promise<void> {
    const wanted = lookup.begin()
    const connection = findModelConnectionForDraft(draft)
    const found: CredentialStatus = connection
      ? await modelConnectionCredentialStatus(connection.id).catch(() => 'unavailable')
      : 'missing'
    if (wanted()) status.value = found
  }

  function forgetTest(): void {
    attempt.supersede()
    test.value = { status: 'idle' }
  }

  function removeKey(): void {
    keyRemoved.value = true
    typedKey.value = ''
    forgetTest()
  }

  /** Another provider brings its own saved key, so nothing typed or removed carries over. */
  function startOver(): void {
    keyRemoved.value = false
    typedKey.value = ''
    forgetTest()
    void readKeyStatus()
  }

  async function savedKey(target: AIModelProfileDraft): Promise<string | null> {
    const connection = keyRemoved.value ? null : findModelConnectionForDraft(target)
    return connection ? resolveModelConnectionAPIKey(connection.id) : null
  }

  async function runTest(): Promise<void> {
    const wanted = attempt.begin()
    const target = { ...draft }
    const { providerID, modelID, customModelID, customBaseURL, customAPIType } = target
    test.value = { status: 'testing' }
    let outcome: ConnectionTest
    try {
      const apiKey = typedKey.value.trim() || (await savedKey(target)) || ''
      if (!wanted()) return
      const result = await testProviderConnection({
        providerID,
        apiKey,
        modelID,
        customModelID,
        customBaseURL,
        customAPIType
      })
      outcome = result.ok ? { status: 'success' } : { status: 'error', reason: result.reason }
    } catch {
      // A credential store's own words never reach the screen.
      outcome = { status: 'error', reason: 'unknown' }
    }
    if (wanted()) test.value = outcome
  }

  void readKeyStatus()

  return {
    keyRemoved,
    hasSavedKey: computed(() => status.value === 'configured' && !keyRemoved.value),
    test,
    forgetTest,
    removeKey,
    startOver,
    runTest
  }
}
