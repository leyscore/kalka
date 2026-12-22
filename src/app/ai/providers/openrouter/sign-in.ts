import * as v from 'valibot'

import { IS_TAURI } from '@kalka/core/constants'

import {
  exchangeOpenRouterCode,
  openRouterAuthorizationURL,
  OPENROUTER_CODE_LIFETIME_MS,
  parseOpenRouterCallback
} from '@/app/ai/providers/openrouter/oauth'
import { createDeferred } from '@/app/runtime/deferred'
import { createPKCEFlow } from '@/app/runtime/pkce'
import { openExternalLink } from '@/app/shell/ui'
import { WEB_APP_ORIGIN } from '@/constants'

/** Served from `public/`; it relays the redirect to the editor over this channel. */
export const OPENROUTER_CALLBACK_PATH = '/oauth/openrouter.html'
export const OPENROUTER_CALLBACK_CHANNEL = 'kalka:openrouter-oauth'
/** Served from `public/` on the web app; it hands the redirect to the desktop app's deep link. */
export const OPENROUTER_DESKTOP_CALLBACK_PATH = '/oauth/openrouter-desktop.html'
/** The name OpenRouter gives the key it creates for this app. */
export const OPENROUTER_KEY_LABEL = 'Kalka'

export type OpenRouterSignInFailure = 'cancelled' | 'blocked' | 'expired' | 'failed'
export type OpenRouterSignInResult =
  | { ok: true; key: string }
  | { ok: false; reason: OpenRouterSignInFailure }

export interface OpenRouterSignInOptions {
  signal: AbortSignal
  /** Prefills the name of the key OpenRouter creates. */
  keyLabel: string
}

export interface OpenRouterSignIn {
  /** Opens the OpenRouter sign-in page again for the same attempt. */
  reopen: () => void
  result: Promise<OpenRouterSignInResult>
}

/** How a sign-in leaves the app, and how OpenRouter's answer finds its way back. */
interface SignInRoute {
  callbackURL: string
  open: (authorizationURL: string) => void | Promise<void>
  /** Passes on the redirect's query until the function it gives is called. */
  listen: (receive: (query: string) => void) => (() => void) | Promise<() => void>
}

/** Ends an attempt early, saying why there is no key. */
class SignInEndedError extends Error {
  override name = 'SignInEndedError'
  constructor(readonly reason: OpenRouterSignInFailure) {
    super(`OpenRouter sign-in ended: ${reason}`)
  }
}

/** `work`, unless the person gives up on the sign-in first. */
async function unlessCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const cancelled = createDeferred<never>()
  const cancel = () => cancelled.reject(new SignInEndedError('cancelled'))
  if (signal.aborted) cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await Promise.race([cancelled.promise, work])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/** One attempt, from OpenRouter's page to the key it issues. `opened` hears the page's address. */
async function attempt(
  route: SignInRoute,
  { signal, keyLabel }: OpenRouterSignInOptions,
  opened: (authorizationURL: string) => void
): Promise<string> {
  const answered = createDeferred<string>()
  const [pkce, stopListening] = await Promise.all([
    createPKCEFlow(48),
    route.listen(answered.resolve)
  ])
  const expiry = setTimeout(
    () => answered.reject(new SignInEndedError('expired')),
    OPENROUTER_CODE_LIFETIME_MS
  )
  try {
    const authorizationURL = openRouterAuthorizationURL(route.callbackURL, pkce, keyLabel)
    opened(authorizationURL)
    await route.open(authorizationURL)
    const query = await unlessCancelled(answered.promise, signal)
    const callback = parseOpenRouterCallback(query, pkce.state)
    if (!callback.ok) {
      throw new SignInEndedError(callback.reason === 'cancelled' ? 'cancelled' : 'failed')
    }
    return await unlessCancelled(exchangeOpenRouterCode(callback.code, pkce.verifier), signal)
  } finally {
    clearTimeout(expiry)
    stopListening()
  }
}

/** The callback page is in this origin and relays the redirect over a channel. */
function listenToChannel(receive: (query: string) => void): () => void {
  const channel = new BroadcastChannel(OPENROUTER_CALLBACK_CHANNEL)
  channel.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
    if (typeof data === 'string') receive(data)
  })
  return () => channel.close()
}

/** What the desktop shell forwards from a `kalka://oauth/<provider>?…` link. */
const DeepLink = v.object({ provider: v.literal('openrouter'), query: v.string() })

/** The hosted callback page opens a deep link, which the desktop shell forwards as an event. */
async function listenToDeepLinks(receive: (query: string) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  return listen<unknown>('oauth-callback', ({ payload }) => {
    if (v.is(DeepLink, payload)) receive(payload.query)
  })
}

function openPopup(url: string): Window | null {
  return window.open(url, 'kalka-openrouter', 'popup,width=520,height=720')
}

/** A popup that returns to this origin. */
function popupRoute(popup: Window): SignInRoute {
  return {
    callbackURL: new URL(OPENROUTER_CALLBACK_PATH, window.location.origin).href,
    open: (authorizationURL) => {
      popup.location.href = authorizationURL
    },
    listen: listenToChannel
  }
}

/** The system browser, which returns to the app through a deep link. */
const systemBrowserRoute: SignInRoute = {
  callbackURL: new URL(OPENROUTER_DESKTOP_CALLBACK_PATH, WEB_APP_ORIGIN).href,
  open: async (authorizationURL) => {
    await openExternalLink(authorizationURL)
  },
  listen: listenToDeepLinks
}

/**
 * Signs in to OpenRouter with OAuth PKCE and returns a new API key for this app. In a browser it
 * must be called from the click that starts it, before anything is awaited, or the browser
 * blocks the popup.
 */
export function signInWithOpenRouter(options: OpenRouterSignInOptions): OpenRouterSignIn {
  let popup = IS_TAURI ? null : openPopup('')
  let authorizationURL = ''

  async function signIn(): Promise<OpenRouterSignInResult> {
    const route = popup ? popupRoute(popup) : systemBrowserRoute
    if (!popup && !IS_TAURI) return { ok: false, reason: 'blocked' }
    try {
      const key = await attempt(route, options, (url) => {
        authorizationURL = url
      })
      return { ok: true, key }
    } catch (error) {
      if (!(error instanceof SignInEndedError)) console.warn('[OpenRouter] Sign-in failed:', error)
      return { ok: false, reason: error instanceof SignInEndedError ? error.reason : 'failed' }
    } finally {
      popup?.close()
    }
  }

  return {
    result: signIn(),
    reopen() {
      if (!authorizationURL) return
      if (IS_TAURI) void openExternalLink(authorizationURL)
      else popup = openPopup(authorizationURL) ?? popup
    }
  }
}
