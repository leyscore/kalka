import * as v from 'valibot'

import type { PKCEFlow } from '@/app/runtime/pkce'

/** OpenRouter's OAuth PKCE flow: https://openrouter.ai/docs/guides/overview/auth/oauth */
export const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth'
export const OPENROUTER_KEYS_URL = 'https://openrouter.ai/api/v1/auth/keys'
/** Authorization codes expire after ten minutes. */
export const OPENROUTER_CODE_LIFETIME_MS = 10 * 60 * 1000

export type OpenRouterCallback =
  | { ok: true; code: string }
  | { ok: false; reason: 'cancelled' | 'mismatch' }

export class OpenRouterKeyExchangeError extends Error {
  override name = 'OpenRouterKeyExchangeError'
  constructor(readonly status: number) {
    super(`OpenRouter key exchange failed with status ${status}`)
  }
}

/** The page that asks the person to let the app have a key, which it will name `keyLabel`. */
export function openRouterAuthorizationURL(
  callbackURL: string,
  { challenge, state }: PKCEFlow,
  keyLabel: string
): string {
  const query = new URLSearchParams({
    callback_url: callbackURL,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    key_label: keyLabel
  })
  return `${OPENROUTER_AUTH_URL}?${query}`
}

/** Reads the redirect OpenRouter sends back, rejecting one that belongs to another attempt. */
export function parseOpenRouterCallback(query: string, expectedState: string): OpenRouterCallback {
  const answer = new URLSearchParams(query)
  if (answer.get('state') !== expectedState) return { ok: false, reason: 'mismatch' }
  const code = answer.get('code')
  return code ? { ok: true, code } : { ok: false, reason: 'cancelled' }
}

const IssuedKey = v.object({ key: v.pipe(v.string(), v.minLength(1)) })

/** Trades an authorization code for an API key; OpenRouter allows this from a browser. */
export async function exchangeOpenRouterCode(
  code: string,
  verifier: string,
  request: typeof fetch = fetch
): Promise<string> {
  const response = await request(OPENROUTER_KEYS_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' })
  })
  const issued = response.ok ? v.safeParse(IssuedKey, await response.json()) : null
  if (!issued?.success) throw new OpenRouterKeyExchangeError(response.status)
  return issued.output.key
}
