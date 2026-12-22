import type { Page } from '@playwright/test'

import type * as ScriptedAgent from './scripted-agent'

const FINISH = 'finish-test-reasoning'

/** Has the agent think, without an answer until the test calls `finishReasoning`. */
export async function installReasoningTransport(page: Page): Promise<void> {
  await page.evaluate(async (event) => {
    const path = '/tests/helpers/chat/scripted-agent.ts'
    const agent: typeof ScriptedAgent = await import(path)
    agent.thinkUntil(event)
  }, FINISH)
}

export async function finishReasoning(page: Page): Promise<void> {
  await page.evaluate((event) => window.dispatchEvent(new Event(event)), FINISH)
}
