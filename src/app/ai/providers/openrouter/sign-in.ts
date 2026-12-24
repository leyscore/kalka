import * as v from 'valibot'

import { IS_TAURI } from '@kalka/core/constants'

import {
  issueOpenRouterKey,
  openRouterCode,
  openRouterPermissionURL,
  OPENROUTER_SIGN_IN_LIMIT_MS
} from '@/app/ai/providers/openrouter/api'
import { createDeferred } from '@/app/runtime/deferred'
import { createPKCEFlow } from '@/app/runtime/pkce'
import { openExternalLink } from '@/app/shell/ui'
import { WEB_APP_ORIGIN } from '@/constants'

/** What the page in `public/oauth/` that a popup returns to posts OpenRouter's answer on. */
const RELAY_CHANNEL = 'kalka:openrouter-oauth'

/** Why there is no key: the person gave up, no window could open, or it took too long. */
export type OpenRouterSignInFailure = 'cancelled' | 'blocked' | 'expired' | 'failed'

export class OpenRouterSignInError extends Error {
  override readonly name = 'OpenRouterSignInError'

  constructor(
    readonly reason: OpenRouterSignInFailure,
    options?: ErrorOptions
  ) {
    super(`OpenRouter sign-in ended: ${reason}`, options)
  }
}

/** How a sign-in leaves the app, and how OpenRouter's answer finds its way back. */
interface SignInRoute {
  callbackURL: string
  open: (authorizationURL: string) => void | Promise<void>
  /** Passes on the redirect's query until the function it gives is called. */
  listen: (receive: (query: string) => void) => (() => void) | Promise<() => void>
}

/** `work`, unless the person gives up on the sign-in first. */
async function unlessCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const cancelled = createDeferred<never>()
  const cancel = () => cancelled.reject(new OpenRouterSignInError('cancelled'))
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
  signal: AbortSignal,
  opened: (authorizationURL: string) => void
): Promise<string> {
  const answered = createDeferred<string>()
  const [pkce, stopListening] = await Promise.all([
    createPKCEFlow(48),
    route.listen(answered.resolve)
  ])
  const expiry = setTimeout(
    () => answered.reject(new OpenRouterSignInError('expired')),
    OPENROUTER_SIGN_IN_LIMIT_MS
  )
  try {
    const authorizationURL = openRouterPermissionURL(route.callbackURL, pkce, 'Kalka')
    opened(authorizationURL)
    await route.open(authorizationURL)
    const query = await unlessCancelled(answered.promise, signal)
    const code = openRouterCode(query, pkce)
    if (!code) throw new OpenRouterSignInError('cancelled')
    return await unlessCancelled(issueOpenRouterKey(code, pkce), signal)
  } finally {
    clearTimeout(expiry)
    stopListening()
  }
}

/** The callback page is in this origin and relays the redirect over a channel. */
function listenToChannel(receive: (query: string) => void): () => void {
  const channel = new BroadcastChannel(RELAY_CHANNEL)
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

/** On the web: OpenRouter sends the popup back to a page of ours, which passes on the code. */
function popupRoute(popup: Window): SignInRoute {
  return {
    callbackURL: new URL('/oauth/openrouter.html', window.location.origin).href,
    open: (authorizationURL) => {
      popup.location.href = authorizationURL
    },
    listen: listenToChannel
  }
}

/** On the desktop: a page on our site receives the code and opens the app with it. */
const systemBrowserRoute: SignInRoute = {
  callbackURL: new URL('/oauth/openrouter-desktop.html', WEB_APP_ORIGIN).href,
  open: async (authorizationURL) => {
    await openExternalLink(authorizationURL)
  },
  listen: listenToDeepLinks
}

/**
 * Signs in to OpenRouter, which gives this app a key of its own. In a browser it must be called
 * from the click that starts it, before anything is awaited, or the browser blocks the popup.
 */
export function signInWithOpenRouter(signal: AbortSignal) {
  let popup = IS_TAURI ? null : openPopup('')
  let authorizationURL = ''

  async function signIn(): Promise<string> {
    if (!popup && !IS_TAURI) throw new OpenRouterSignInError('blocked')
    const route = popup ? popupRoute(popup) : systemBrowserRoute
    try {
      return await attempt(route, signal, (url) => {
        authorizationURL = url
      })
    } catch (error) {
      if (error instanceof OpenRouterSignInError) throw error
      console.warn('[OpenRouter] Sign-in failed:', error)
      throw new OpenRouterSignInError('failed', { cause: error })
    } finally {
      popup?.close()
    }
  }

  return {
    /** The key, or an `OpenRouterSignInError`. */
    key: signIn(),
    /** Shows OpenRouter's page once more, for whoever closed or lost it. */
    reopen: () => {
      if (!authorizationURL) return
      if (IS_TAURI) void openExternalLink(authorizationURL)
      else popup = openPopup(authorizationURL) ?? popup
    }
  }
}
