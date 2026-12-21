import { tryOnScopeDispose } from '@vueuse/core'
import { reactive } from 'vue'

import { fetchOpenRouterKeyInfo } from '@/app/ai/providers/openrouter/key'
import {
  signInWithOpenRouter,
  type OpenRouterSignInFailure,
  type OpenRouterSignInOptions
} from '@/app/ai/providers/openrouter/sign-in'

import type { OnboardingConnectionState } from './connections'
import type { OnboardingAccess } from './plan'

export type OnboardingSignInStatus = 'idle' | 'waiting' | 'verifying' | OpenRouterSignInFailure

interface SignInAttempt {
  stop: () => void
  reopen: () => void
}

interface OnboardingSignInOptions {
  connection: (providerID: OnboardingAccess) => OnboardingConnectionState
  resetTest: (providerID: OnboardingAccess) => void
}

/** Signs in to a provider in its own window, which hands over a key in place of a pasted one. */
export function useOnboardingSignIn({ connection, resetTest }: OnboardingSignInOptions) {
  const statuses = reactive(new Map<OnboardingAccess, OnboardingSignInStatus>())
  /** At most one attempt each. Once taken out of here, an attempt has no say any more. */
  const attempts = new Map<OnboardingAccess, SignInAttempt>()

  function abandon(providerID: OnboardingAccess): void {
    attempts.get(providerID)?.stop()
    attempts.delete(providerID)
  }

  function cancelSignIn(providerID: OnboardingAccess): void {
    abandon(providerID)
    statuses.set(providerID, 'idle')
  }

  /** Goes back to having no account, to sign in with another one or paste a key. */
  function signOut(providerID: OnboardingAccess): void {
    cancelSignIn(providerID)
    const state = connection(providerID)
    state.account = null
    state.apiKey = ''
    resetTest(providerID)
  }

  /** Opens the provider's window, which a browser allows only while handling the click. */
  function signIn(
    providerID: OnboardingAccess,
    labels: Pick<OpenRouterSignInOptions, 'keyLabel'>
  ): void {
    if (providerID !== 'openrouter') return
    abandon(providerID)
    const abort = new AbortController()
    const { result, reopen } = signInWithOpenRouter({ ...labels, signal: abort.signal })
    const attempt = { stop: () => abort.abort(), reopen }
    attempts.set(providerID, attempt)
    statuses.set(providerID, 'waiting')
    const abandoned = () => attempts.get(providerID) !== attempt

    async function outcome(): Promise<OnboardingSignInStatus | null> {
      const answer = await result
      if (abandoned()) return null
      if (!answer.ok) return answer.reason
      // Asking OpenRouter about the key is free, where a test message needs credits.
      statuses.set(providerID, 'verifying')
      const account = await fetchOpenRouterKeyInfo(answer.key).catch(() => null)
      if (abandoned()) return null
      if (!account) return 'failed'
      resetTest(providerID)
      Object.assign(connection(providerID), { account, apiKey: answer.key })
      return 'idle'
    }

    async function finish(): Promise<void> {
      const status = await outcome()
      if (!status) return
      attempts.delete(providerID)
      statuses.set(providerID, status)
    }
    void finish()
  }

  tryOnScopeDispose(() => [...attempts.keys()].forEach(abandon))

  return {
    signIn,
    signOut,
    cancelSignIn,
    reopenSignIn: (providerID: OnboardingAccess) => attempts.get(providerID)?.reopen(),
    signInStatus: (providerID: OnboardingAccess) => statuses.get(providerID) ?? 'idle'
  }
}
