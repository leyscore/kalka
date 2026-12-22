import * as v from 'valibot'

/** Describes the key it is called with, without using credits. */
export const OPENROUTER_KEY_INFO_URL = 'https://openrouter.ai/api/v1/key'

export interface OpenRouterKeyInfo {
  label: string
  /** The account has never bought credits, so only free models will answer. */
  freeTier: boolean
}

export class OpenRouterKeyError extends Error {
  override name = 'OpenRouterKeyError'
  constructor(readonly status: number) {
    super(`OpenRouter rejected the key with status ${status}`)
  }
}

/** Only the fields setup shows; anything missing reads as an unnamed key on the free tier. */
const KeyInfo = v.pipe(
  v.object({
    data: v.object({
      label: v.fallback(v.string(), ''),
      is_free_tier: v.fallback(v.boolean(), false)
    })
  }),
  v.transform(({ data }): OpenRouterKeyInfo => ({ label: data.label, freeTier: data.is_free_tier }))
)

/** Checks that OpenRouter accepts a key and reports what it belongs to. */
export async function fetchOpenRouterKeyInfo(
  key: string,
  request: typeof fetch = fetch
): Promise<OpenRouterKeyInfo> {
  const headers = { authorization: `Bearer ${key}` }
  const response = await request(OPENROUTER_KEY_INFO_URL, { headers })
  if (!response.ok) throw new OpenRouterKeyError(response.status)
  const info = v.safeParse(KeyInfo, await response.json())
  return info.success ? info.output : { label: '', freeTier: false }
}
