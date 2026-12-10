import { tryOnScopeDispose } from '@vueuse/core'
import { reactive } from 'vue'

import { serializeChatGPTSession } from '@/app/ai/providers/chatgpt/oauth'
import { signInWithChatGPT } from '@/app/ai/providers/chatgpt/sign-in'
import { fetchOpenRouterKeyInfo } from '@/app/ai/providers/openrouter/key'
import {
  signInWithOpenRouter,
  type OpenRouterSignInFailure,
  type OpenRouterSignInOptions
} from '@/app/ai/providers/openrouter/sign-in'
import { isTauri } from '@/app/tauri/env'

import type { OnboardingAccount, OnboardingConnectionState } from './connections'
import type { OnboardingAccess } from './plan'

export type OnboardingSignInStatus = 'idle' | 'waiting' | 'verifying' | OpenRouterSignInFailure

type SignInOutcome =
  | {
      ok: true
      /** What is stored as the connection's credential: a key, or a session that stands in for one. */
      apiKey: string
      /** Confirms the credential with the provider; null when it does not work. */
      account: () => Promise<OnboardingAccount | null>
    }
  | { ok: false; reason: OpenRouterSignInFailure }

/** One sign-in with a provider, whichever provider it is. */
interface SignInAttempt {
  reopen: () => void
  result: Promise<SignInOutcome>
}

/**
 * Whether a provider can be connected by signing in rather than pasting a key. OpenAI offers
 * the ChatGPT sign-in to apps that run on the person's machine, so only the desktop app has it.
 */
export function onboardingSignInAvailable(providerID: OnboardingAccess): boolean {
  if (providerID === 'openrouter') return true
  return providerID === 'openai' && isTauri()
}

function openRouterAttempt(options: OpenRouterSignInOptions): SignInAttempt {
  const sign = signInWithOpenRouter(options)
  const result = sign.result.then((outcome): SignInOutcome =>
    outcome.ok
      ? {
          ok: true,
          apiKey: outcome.key,
          // The key is checked with OpenRouter directly, which costs nothing and needs no credits.
          account: () => fetchOpenRouterKeyInfo(outcome.key).catch(() => null)
        }
      : outcome
  )
  return { reopen: sign.reopen, result }
}

/** Signing in to ChatGPT gives OpenAI a session that spends the person's plan, not a key. */
function chatGPTAttempt(signal: AbortSignal): SignInAttempt {
  const sign = signInWithChatGPT({ signal })
  const result = sign.result.then((outcome): SignInOutcome =>
    outcome.ok
      ? {
          ok: true,
          apiKey: serializeChatGPTSession(outcome.session),
          account: () => Promise.resolve({ label: outcome.session.account.email, freeTier: false })
        }
      : outcome
  )
  return { reopen: sign.reopen, result }
}

interface OnboardingSignInOptions {
  connection: (providerID: OnboardingAccess) => OnboardingConnectionState
  resetTest: (providerID: OnboardingAccess) => void
}

/** Provider sign-in that fills the connection's credential, then checks it with the provider. */
export function useOnboardingSignIn({ connection, resetTest }: OnboardingSignInOptions) {
  const statuses = reactive<Partial<Record<OnboardingAccess, OnboardingSignInStatus>>>({})
  const attempts = new Map<OnboardingAccess, { controller: AbortController; sign: SignInAttempt }>()

  tryOnScopeDispose(() => {
    for (const { controller } of attempts.values()) controller.abort()
    attempts.clear()
  })

  function signInStatus(providerID: OnboardingAccess): OnboardingSignInStatus {
    return statuses[providerID] ?? 'idle'
  }

  async function complete(providerID: OnboardingAccess, sign: SignInAttempt): Promise<void> {
    const current = () => attempts.get(providerID)?.sign === sign
    const result = await sign.result
    if (!current()) return
    if (!result.ok) {
      attempts.delete(providerID)
      statuses[providerID] = result.reason
      return
    }
    statuses[providerID] = 'verifying'
    const account = await result.account()
    if (!current()) return
    attempts.delete(providerID)
    if (!account) {
      statuses[providerID] = 'failed'
      return
    }
    resetTest(providerID)
    Object.assign(connection(providerID), { apiKey: result.apiKey, account })
    statuses[providerID] = 'idle'
  }

  /** Forgets a signed-in key so another account can sign in or a key can be pasted. */
  function signOut(providerID: OnboardingAccess): void {
    cancelSignIn(providerID)
    Object.assign(connection(providerID), { apiKey: '', account: null })
    resetTest(providerID)
    statuses[providerID] = 'idle'
  }

  /** Call directly from the click that starts sign-in, so the browser allows its popup. */
  function signIn(
    providerID: OnboardingAccess,
    labels: Pick<OpenRouterSignInOptions, 'keyLabel'>
  ): void {
    if (!onboardingSignInAvailable(providerID)) return
    attempts.get(providerID)?.controller.abort()
    const controller = new AbortController()
    const sign =
      providerID === 'openai'
        ? chatGPTAttempt(controller.signal)
        : openRouterAttempt({ ...labels, signal: controller.signal })
    attempts.set(providerID, { controller, sign })
    statuses[providerID] = 'waiting'
    void complete(providerID, sign)
  }

  function reopenSignIn(providerID: OnboardingAccess): void {
    attempts.get(providerID)?.sign.reopen()
  }

  /** Stops an attempt, including one whose key is still being checked. */
  function cancelSignIn(providerID: OnboardingAccess): void {
    attempts.get(providerID)?.controller.abort()
    attempts.delete(providerID)
    statuses[providerID] = 'idle'
  }

  return { signInStatus, signIn, reopenSignIn, cancelSignIn, signOut }
}
