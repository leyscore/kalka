import { ref, watch, type Ref } from 'vue'

import { describeDiagnosticError, recordMCPConnectionFailure } from '@/app/diagnostics'
import { failureText } from '@/app/settings/failure'

import { isOAuthConnection, isSignedIn, signInMCPConnection, signOutMCPConnection } from '../oauth'
import type { MCPConnection } from '../types'

export type MCPOAuthStatus = 'signed-in' | 'signed-out' | 'signing-in'

/** Signs a saved connection in and out. It happens in the browser, so the editor only waits. */
export function useMCPOAuthSignIn(connection: Readonly<Ref<MCPConnection | undefined>>) {
  const status = ref<MCPOAuthStatus>('signed-out')
  const error = ref('')

  /** The connection as it is now, when it signs in this way at all. */
  function target() {
    const saved = connection.value
    return saved && isOAuthConnection(saved) ? saved : null
  }

  async function refresh(): Promise<void> {
    const saved = target()
    const signedIn = saved !== null && (await isSignedIn(saved))
    status.value = signedIn ? 'signed-in' : 'signed-out'
  }

  async function signIn(): Promise<void> {
    const saved = target()
    if (!saved) return
    status.value = 'signing-in'
    error.value = ''
    await signInMCPConnection(saved).catch((cause: unknown) => {
      error.value = failureText(cause)
      recordMCPConnectionFailure({ operation: 'connect', ...describeDiagnosticError(cause) })
    })
    await refresh()
  }

  async function signOut(): Promise<void> {
    const saved = target()
    if (!saved) return
    await signOutMCPConnection(saved)
    await refresh()
  }

  watch(() => connection.value?.id, refresh, { immediate: true })

  return { status, error, signIn, signOut }
}
