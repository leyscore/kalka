import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { ChatHarness } from '#tests/helpers/chat/harness'

/**
 * The key to talk to a real model with. Asked for inside the tests, because `bun run test` also
 * loads this file, only to leave it out, on machines that have no key.
 */
function openRouterKey(): string {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is required for real LLM smoke tests')
  return apiKey
}

test('a real model answers with a heading and code', { tag: '@real-llm' }, async ({ page }) => {
  const apiKey = openRouterKey()
  const chat = new ChatHarness(page)
  await chat.open()
  await new CanvasHelper(page).waitForInit()
  await chat.configureOpenRouter(apiKey)

  await chat.submit(
    'Without calling any tool, answer with a short Markdown heading, then a TypeScript code block that holds only: const ready = true'
  )

  const reply = chat.assistantMessage().locator('.markdown-content')
  await expect(reply.locator('.shiki')).toContainText('const ready = true', { timeout: 60_000 })
  // The answer ends a little after its code.
  await expect(reply).toHaveAttribute('data-markdown-mode', 'static', { timeout: 60_000 })
})
