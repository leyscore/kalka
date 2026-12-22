import type { Page } from '@playwright/test'

/** What the Vision model says of every picture. */
const FINDINGS = 'A centered portrait on a light background.'

/**
 * Answers for the Vision model, which describes the pictures sent with a message. The app asks it
 * on OpenRouter itself, not through the chat's agent, so a scripted agent alone would not do.
 */
export async function routeVisionModel(page: Page): Promise<void> {
  const answer = { message: { role: 'assistant', content: FINDINGS }, finish_reason: 'stop' }
  const completion = {
    id: 'vision-test',
    object: 'chat.completion',
    created: 0,
    model: 'test/vision',
    choices: [{ index: 0, ...answer }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
  }
  await page.route('https://openrouter.ai/api/v1/chat/completions', (route) =>
    route.fulfill({ json: completion })
  )
}
