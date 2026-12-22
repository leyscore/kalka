import type { Page } from '@playwright/test'

import type * as ScriptedAgent from './scripted-agent'

/** Has a script answer the chat, by what each request asks for: see `answerFromKeywords`. */
export async function injectMockChatTransport(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const path = '/tests/helpers/chat/scripted-agent.ts'
    const agent: typeof ScriptedAgent = await import(path)
    agent.answerFromKeywords()
  })
}
