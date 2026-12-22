import type { Page } from '@playwright/test'

import type * as Installer from './browser'
import type { RenderStreamScenario } from './model'

/** Has a scripted model draw in the page's document; gives what lets it go on, step by step. */
export const installRenderStream = (page: Page, drawing: RenderStreamScenario) =>
  page.evaluateHandle(async (scenario) => {
    const path = '/tests/helpers/chat/render-stream/browser.ts'
    const { installBrowserRenderStream }: typeof Installer = await import(path)
    return installBrowserRenderStream(scenario)
  }, drawing)
