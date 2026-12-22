import * as v from 'valibot'

import type { PKCEFlow } from '@/app/runtime/pkce'

/** An authorization code is only good for ten minutes, so an attempt lasts no longer. */
export const OPENROUTER_SIGN_IN_LIMIT_MS = 600_000

const CHALLENGE_METHOD = 'S256'

/**
 * Asks OpenRouter's API, which browsers may call too, and reads the answer. A refusal and an
 * answer without what was asked for are both errors.
 */
async function ask<Schema extends v.GenericSchema>(
  path: string,
  init: RequestInit,
  answer: Schema,
  request: typeof fetch
): Promise<v.InferOutput<Schema>> {
  const response = await request(`https://openrouter.ai/api/v1/${path}`, init)
  if (!response.ok) throw new Error(`OpenRouter answered ${path} with status ${response.status}`)
  return v.parse(answer, await response.json())
}

/** Whose key it is, as far as OpenRouter says; it says nothing of the rest. */
const keyOwner = v.fallback(
  v.object({
    data: v.object({
      label: v.fallback(v.string(), ''),
      is_free_tier: v.fallback(v.boolean(), false)
    })
  }),
  { data: { label: '', is_free_tier: false } }
)

/** Checks that OpenRouter takes a key, which costs no credits, and tells whose it is. */
export async function openRouterAccount(key: string, request = fetch) {
  const headers = { authorization: `Bearer ${key}` }
  const { data } = await ask('key', { headers }, keyOwner, request)
  return {
    label: data.label,
    /** Credits were never bought, so only the free models answer. */
    freeTier: data.is_free_tier
  }
}

export type OpenRouterAccount = Awaited<ReturnType<typeof openRouterAccount>>

/**
 * The page that asks the person to let Kalka have a key, the first step of OpenRouter's PKCE flow
 * (https://openrouter.ai/docs/guides/overview/auth/oauth). The key is named after `keyLabel`.
 */
export function openRouterPermissionURL(
  callbackURL: string,
  { challenge, state }: PKCEFlow,
  keyLabel: string
): string {
  const url = new URL('https://openrouter.ai/auth')
  url.search = new URLSearchParams({
    callback_url: callbackURL,
    code_challenge: challenge,
    code_challenge_method: CHALLENGE_METHOD,
    state,
    key_label: keyLabel
  }).toString()
  return url.href
}

/** The code in OpenRouter's answer to this attempt, or null when the person said no. */
export function openRouterCode(redirectQuery: string, { state }: PKCEFlow): string | null {
  const answer = new URLSearchParams(redirectQuery)
  if (answer.get('state') !== state) throw new Error('OpenRouter answered another sign-in')
  return answer.get('code') || null
}

const issuedKey = v.object({ key: v.pipe(v.string(), v.nonEmpty()) })

/** Trades the code for the key, the last step. */
export async function issueOpenRouterKey(code: string, { verifier }: PKCEFlow, request = fetch) {
  const proof = { code, code_verifier: verifier, code_challenge_method: CHALLENGE_METHOD }
  const init = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(proof)
  }
  const { key } = await ask('auth/keys', init, issuedKey, request)
  return key
}
