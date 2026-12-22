import type { Page } from '@playwright/test'

/** A model only the catalog served here lists: seeing it means the catalog has loaded. */
export const CATALOG_ONLY_MODEL = 'Catalog Test Model'

const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions'

/** An answer in the shape every OpenAI-compatible provider gives; `id` and `model` are made up. */
const completion = (object: string, choice: object) => ({
  object,
  id: 'test',
  model: 'test/model',
  created: 0,
  choices: [{ index: 0, ...choice }]
})

/** Lists one model in place of all of models.dev, so pickers never wait for the real list. */
export async function routeModelCatalog(page: Page): Promise<void> {
  const model = {
    name: CATALOG_ONLY_MODEL,
    release_date: '2026-01-01',
    tool_call: true,
    attachment: true,
    modalities: { output: ['text'] },
    limit: { output: 16_384 },
    cost: { input: 2, output: 8, cache_read: 0.5 }
  }
  const catalog = { openrouter: { models: { 'test/catalog-model': model } } }
  await page.route('https://models.dev/api.json', (route) => route.fulfill({ json: catalog }))
}

/**
 * Describes any attached image. The Vision model is asked by itself, not through the chat's
 * transport, so without this a message with images would reach the network.
 */
export async function routeVisionModel(page: Page): Promise<void> {
  const message = { role: 'assistant', content: 'A centered portrait on a light background.' }
  const json = {
    ...completion('chat.completion', { message, finish_reason: 'stop' }),
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
  }
  await page.route(OPENROUTER, (route) => route.fulfill({ json }))
}

/** OpenRouter with one key that works, answered with `reply`. Gives the keys it was shown. */
export async function routeOpenRouterKey(page: Page, valid: string, reply: string) {
  const shown: string[] = []
  const events = [
    completion('chat.completion.chunk', {
      delta: { role: 'assistant', content: reply },
      finish_reason: null
    }),
    completion('chat.completion.chunk', { delta: {}, finish_reason: 'stop' })
  ]
  const body = [...events.map((event) => JSON.stringify(event)), '[DONE]']
    .map((data) => `data: ${data}\n\n`)
    .join('')
  await page.route(OPENROUTER, async (route) => {
    const authorization = (await route.request().headerValue('authorization')) ?? ''
    const key = authorization.replace('Bearer ', '')
    shown.push(key)
    await (key === valid
      ? route.fulfill({ contentType: 'text/event-stream', body })
      : route.fulfill({ status: 401, json: { error: { message: 'User not found.', code: 401 } } }))
  })
  return shown
}
