import type { BrowserContext, Page, Route } from '@playwright/test'

/** What stands in for a provider lets pages of any address call it, as the real ones do. */
const OPEN_TO_ALL = Object.fromEntries(
  ['origin', 'headers', 'methods'].map((what) => [`access-control-allow-${what}`, '*'])
)

/** Answers with JSON. The browser's question before a call is answered too. */
function answer(route: Route, json: unknown): Promise<void> {
  if (route.request().method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers: OPEN_TO_ALL })
  }
  return route.fulfill({ headers: OPEN_TO_ALL, json })
}

/** A model's whole answer, "ok", in the shape OpenAI gave it. */
const saysOk = (model: string) => ({
  id: 'answer-1',
  object: 'chat.completion',
  created: 0,
  model,
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
})

/** A server of one's own at `address`, which answers like OpenAI's. */
export async function serveModel(page: Page, address: string, model: string): Promise<void> {
  await page.route(`${address}/**`, (route) => answer(route, saysOk(model)))
}

/** What a stand-in for OpenRouter was asked while someone signed in. */
export interface SignIn {
  /** The codes traded for a key. */
  trades: unknown[]
  /** The `Authorization` each question about a key came with. */
  checks: (string | undefined)[]
}

/**
 * Stands in for OpenRouter. Its sign-in page agrees at once and sends the person back with
 * `code`, which buys `key`.
 */
export async function serveOpenRouter(
  context: BrowserContext,
  { code, key }: { code: string; key: string }
): Promise<SignIn> {
  const seen: SignIn = { trades: [], checks: [] }
  await context.route('https://openrouter.ai/auth?**', (route) => {
    const asked = new URL(route.request().url()).searchParams
    const back = new URL(asked.get('callback_url') ?? '')
    back.searchParams.set('code', code)
    back.searchParams.set('state', asked.get('state') ?? '')
    return route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(back.href)})</script>`
    })
  })
  await context.route('https://openrouter.ai/api/v1/**', (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    const asks = request.method() !== 'OPTIONS'
    if (pathname.endsWith('/auth/keys')) {
      if (asks) seen.trades.push(request.postDataJSON())
      return answer(route, { key })
    }
    if (pathname.endsWith('/v1/key')) {
      if (asks) seen.checks.push(request.headers().authorization)
      return answer(route, { data: { label: 'Kalka', is_free_tier: false } })
    }
    return answer(route, saysOk('anthropic/claude-sonnet-5'))
  })
  return seen
}
