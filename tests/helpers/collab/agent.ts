import type { Page } from '@playwright/test'

import type * as AgentModule from './agent-browser'

/** Puts an agent at work in someone's browser; gives the agent's name and the page's id. */
export function startAgent(page: Page, ...where: [pageName: string, x: number, y: number]) {
  return page.evaluate(async (place) => {
    const path = '/tests/helpers/collab/agent-browser.ts'
    const { startTestAgent }: typeof AgentModule = await import(path)
    return startTestAgent(...place)
  }, where)
}
